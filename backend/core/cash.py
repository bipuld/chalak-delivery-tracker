"""Cash on delivery, from the door to the office.

Every rupee is a line in a ledger that is only ever added to: what a driver collected,
what the office received, and corrections. What a driver still has to give is the sum of
their lines, so changing a delivery later cannot change it. Money leaves a driver's
balance only when the office says it has received it, and the driver sees every such line
and can object.
"""
from decimal import Decimal

from django.db import transaction
from django.db.models import Sum
from django.shortcuts import get_object_or_404
from django.utils import timezone
from drf_spectacular.types import OpenApiTypes
from drf_spectacular.utils import OpenApiParameter, extend_schema
from rest_framework import serializers
from rest_framework.exceptions import PermissionDenied, ValidationError
from rest_framework.response import Response
from rest_framework.views import APIView

from .live import broadcast, tell
from .models import CashEntry, CashHandover, User
from .views import IsMember

H = CashHandover.Status
ZERO = Decimal("0.00")


def cash_text(n):
    """Plain grouping. The sign of the money is added for the person who reads it."""
    return f"{n:.2f}"


def held(company):
    """{driver id: rupees the driver still has to give}"""
    return {r["driver"]: r["n"] for r in CashEntry.objects.filter(company=company).order_by().values("driver").annotate(n=Sum("amount"))}


def balance(driver):
    return CashEntry.objects.filter(driver=driver).aggregate(n=Sum("amount"))["n"] or ZERO


def waiting(driver):
    """What the driver says they gave and the office has not answered yet."""
    return driver.handovers.filter(status=H.WAITING).aggregate(n=Sum("amount"))["n"] or ZERO


def lock(driver):
    """One change of a driver's cash at a time."""
    return User.objects.select_for_update().get(pk=driver.pk)


def changed(driver):
    broadcast(driver.company_id, {"type": "cash", "driver": driver.pk})
    tell(driver.pk, {"type": "cash", "driver": driver.pk})


def collected(delivery, amount, note, at):
    """Called once, when a driver marks a delivery as delivered."""
    from .notify import notify
    from .services import dispatchers

    lock(delivery.driver)
    if amount:
        CashEntry.objects.create(
            company=delivery.company, driver=delivery.driver, kind=CashEntry.Kind.COLLECTED, amount=amount,
            delivery=delivery, actor=delivery.driver, note=note, created_at=at,
        )
    if amount != delivery.cod_amount:
        notify(
            dispatchers(delivery.company_id), "cash_short", delivery, driver=delivery.driver.name, person=delivery.driver_id,
            amount=cash_text(amount), due=cash_text(delivery.cod_amount), reason=note or "-",
        )
    changed(delivery.driver)


def _receive(handover, amount, actor):
    if amount > balance(handover.driver):
        raise ValidationError({"amount": ["The driver does not hold this much cash."]})
    now = timezone.now()
    handover.status, handover.amount, handover.received_by, handover.answered_at = H.CONFIRMED, amount, actor, now
    handover.save()
    CashEntry.objects.create(
        company=handover.company, driver=handover.driver, kind=CashEntry.Kind.HANDED_OVER, amount=-amount,
        handover=handover, actor=actor, note=handover.note, created_at=now,
    )


class HandoverSerializer(serializers.ModelSerializer):
    driver_name = serializers.CharField(source="driver.name", read_only=True)
    received_by_name = serializers.CharField(source="received_by.name", read_only=True, default="")
    op_id = serializers.UUIDField(required=False, write_only=True)
    driver = serializers.PrimaryKeyRelatedField(queryset=User.objects.filter(role=User.Role.DRIVER), required=False)

    class Meta:
        model = CashHandover
        fields = [
            "id", "op_id", "driver", "driver_name", "amount", "declared", "note", "status", "reason", "objection",
            "received_by_name", "created_at", "answered_at",
        ]
        read_only_fields = ["declared", "status", "reason", "objection", "answered_at", "created_at"]


def cycle(driver_id, left):
    """Since the driver last owed nothing: how much was collected, and how much given."""
    got = given = ZERO
    for amount, kind in CashEntry.objects.filter(driver=driver_id).order_by("-id").values_list("amount", "kind")[:2000]:
        if left <= 0:
            break
        left -= amount
        if kind == CashEntry.Kind.COLLECTED:
            got += amount
        else:
            given -= amount
    return got, given


def person(driver, left):
    got, given = cycle(driver.pk, left)
    wait = waiting(driver)
    return {
        "id": driver.pk, "name": driver.name, "active": driver.is_active, "held": f"{left:.2f}", "collected": f"{got:.2f}",
        "given": f"{given:.2f}", "waiting": f"{wait:.2f}", "free": f"{left - wait:.2f}",
    }


def text(data, field, required=False):
    value = serializers.CharField(max_length=255, allow_blank=not required, default="").run_validation(data.get(field, ""))
    return value.strip()


def money(data, field="amount"):
    return serializers.DecimalField(max_digits=10, decimal_places=2, min_value=Decimal("0.01")).run_validation(data.get(field))


class CashView(APIView):
    permission_classes = [IsMember]

    @extend_schema(responses=OpenApiTypes.OBJECT)
    def get(self, request):
        me, company = request.user, request.user.company
        rows = CashHandover.objects.filter(company=company).select_related("driver", "received_by")
        show = lambda q: HandoverSerializer(q, many=True).data
        if me.role == User.Role.DRIVER:
            return Response({**person(me, balance(me)), "history": show(rows.filter(driver=me)[:30])})
        have = held(company)
        start = timezone.localtime().replace(hour=0, minute=0, second=0, microsecond=0)
        drivers = company.users.filter(role=User.Role.DRIVER).order_by("name")
        today = (
            rows.filter(status=H.CONFIRMED, answered_at__gte=start).order_by()
            .values("received_by", "received_by__name").annotate(n=Sum("amount"))
        )
        return Response({
            "total": f"{sum(have.values(), ZERO):.2f}",
            "drivers": [person(d, have.get(d.pk, ZERO)) for d in drivers if d.is_active or have.get(d.pk)],
            "waiting": show(rows.filter(status=H.WAITING).order_by("created_at")),
            "objections": show(rows.filter(status=H.CONFIRMED).exclude(objection="").order_by("created_at")),
            "today": [{"id": r["received_by"], "name": r["received_by__name"] or "", "amount": f"{r['n']:.2f}"} for r in today],
            "history": show(rows.exclude(status=H.WAITING)[:40]),
        })

    @extend_schema(request=HandoverSerializer, responses={201: HandoverSerializer})
    @transaction.atomic
    def post(self, request):
        """The office records what it received, or a driver says what they gave and the office answers."""
        from .notify import notify
        from .services import dispatchers

        me = request.user
        body = HandoverSerializer(data=request.data)
        body.is_valid(raise_exception=True)
        data = body.validated_data
        office = me.role == User.Role.DISPATCHER
        driver = data.get("driver") if office else me
        if not office and data.get("driver") not in (None, me):
            raise PermissionDenied
        if driver is None or driver.company_id != me.company_id:
            raise ValidationError({"driver": ["Choose one of your drivers."]})
        driver = lock(driver)
        op = {"op_id": data["op_id"]} if data.get("op_id") else {}
        if op:  # the same tap sent twice is one handover
            old = CashHandover.objects.filter(**op).first()
            if old:
                if old.created_by_id != me.pk:
                    raise ValidationError({"op_id": ["Already used."]})
                return Response(HandoverSerializer(old).data)
        amount = data["amount"]
        if amount > balance(driver) - waiting(driver):
            code = "This is more than you still have to give." if not office else (
                "The driver does not hold this much cash." if amount > balance(driver) else "Answer what this driver has already declared first."
            )
            raise ValidationError({"amount": [code]})
        entry = CashHandover.objects.create(
            company=me.company, driver=driver, amount=amount, declared=amount, note=data.get("note", ""), created_by=me, status=H.WAITING, **op
        )
        if office:
            _receive(entry, amount, me)
            notify([driver], "cash_got", name=me.name, person=me.pk, amount=cash_text(amount), left=cash_text(balance(driver)))
        else:
            notify(dispatchers(me.company_id), "cash_given", name=me.name, person=me.pk, amount=cash_text(amount), left=cash_text(balance(driver) - waiting(driver)))
        changed(driver)
        return Response(HandoverSerializer(entry).data, status=201)


class CashActionView(APIView):
    """What can happen to a handover.

    By the office: confirm (with the amount it counted), reject, void a wrong one, or settle an objection.
    By the driver: withdraw before it is answered, or object to what the office wrote.
    """

    permission_classes = [IsMember]
    OFFICE, DRIVER = ("confirm", "reject", "void", "settle"), ("withdraw", "object")

    @extend_schema(request=OpenApiTypes.OBJECT, responses=HandoverSerializer)
    @transaction.atomic
    def post(self, request, pk, action):
        from .notify import notify
        from .services import dispatchers

        me, office = request.user, request.user.role == User.Role.DISPATCHER
        entry = get_object_or_404(CashHandover, pk=pk, company=me.company_id, **({} if office else {"driver": me}))
        if action not in (self.OFFICE if office else self.DRIVER):
            raise PermissionDenied
        driver = lock(entry.driver)
        entry = CashHandover.objects.select_for_update().get(pk=pk)
        entry.driver = driver
        expected = H.WAITING if action in ("confirm", "reject", "withdraw") else H.CONFIRMED
        if entry.status != expected or (action == "settle" and not entry.objection):
            return Response({"code": "over"}, status=409)
        reason = text(request.data, "reason", required=action in ("reject", "void", "object", "settle"))
        if action == "confirm":
            counted = money(request.data) if request.data.get("amount") not in (None, "") else entry.amount
            entry.reason = reason
            _receive(entry, counted, me)
            left = cash_text(balance(driver))
            if counted == entry.declared:
                notify([driver], "cash_ok", name=me.name, person=me.pk, amount=cash_text(counted), left=left)
            else:
                notify([driver], "cash_diff", name=me.name, person=me.pk, amount=cash_text(counted), due=cash_text(entry.declared), left=left)
        elif action in ("reject", "withdraw"):
            entry.status, entry.reason, entry.answered_at = H.REJECTED if office else H.WITHDRAWN, reason, timezone.now()
            entry.received_by = me if office else None
            entry.save()
            if office:
                notify([driver], "cash_no", name=me.name, person=me.pk, amount=cash_text(entry.amount), reason=reason)
        elif action == "void":
            entry.status, entry.reason, entry.objection = H.VOID, reason, ""
            entry.save()
            CashEntry.objects.create(
                company=entry.company, driver=driver, kind=CashEntry.Kind.CORRECTION, amount=entry.amount, handover=entry, actor=me, note=reason
            )
            notify([driver], "cash_void", name=me.name, person=me.pk, amount=cash_text(entry.amount), left=cash_text(balance(driver)), reason=reason)
        elif action == "object":
            if entry.objection:
                return Response({"code": "over"}, status=409)
            entry.objection = reason
            entry.save()
            notify(dispatchers(me.company_id), "cash_wrong", name=me.name, person=me.pk, amount=cash_text(entry.amount), reason=reason)
        else:
            entry.objection, entry.reason = "", reason
            entry.save()
            notify([driver], "cash_settled", name=me.name, person=me.pk, amount=cash_text(entry.amount), reason=reason)
        changed(driver)
        return Response(HandoverSerializer(entry).data)


class LedgerView(APIView):
    """A driver's cash, line by line, each with what was left after it."""

    permission_classes = [IsMember]

    @extend_schema(parameters=[OpenApiParameter("driver", int)], responses=OpenApiTypes.OBJECT)
    def get(self, request):
        me = request.user
        pk = request.query_params.get("driver", "")
        driver = me if me.role == User.Role.DRIVER else get_object_or_404(
            User, pk=pk if pk.isdecimal() and len(pk) < 19 else 0, company=me.company_id, role=User.Role.DRIVER
        )
        left, rows = balance(driver), []
        for e in CashEntry.objects.filter(driver=driver).select_related("delivery", "actor").order_by("-id")[:100]:
            rows.append({
                "id": e.pk, "kind": e.kind, "amount": f"{e.amount:.2f}", "left": f"{left:.2f}", "note": e.note, "created_at": e.created_at,
                "delivery": e.delivery_id, "customer": e.delivery.customer_name if e.delivery else "", "by": e.actor.name if e.actor else "",
            })
            left -= e.amount
        return Response({**person(driver, balance(driver)), "rows": rows})
