import uuid

from django.db import migrations, models


def open_the_book(apps, schema_editor):
    """Turns what is already there into ledger lines, in the order it happened."""
    Delivery, Handover, Entry = (apps.get_model("core", m) for m in ("Delivery", "CashHandover", "CashEntry"))
    lines = []
    done = Delivery.objects.filter(status="delivered")
    done.update(cash_collected=models.F("cod_amount"))
    for d in done.filter(driver__isnull=False, cod_amount__gt=0).iterator():
        lines.append(Entry(
            company_id=d.company_id, driver_id=d.driver_id, kind="collected", amount=d.cod_amount, delivery_id=d.pk,
            actor_id=d.driver_id, created_at=d.closed_at or d.created_at,
        ))
    for h in Handover.objects.all():
        h.op_id, h.status, h.declared, h.created_by_id, h.answered_at = uuid.uuid4(), "confirmed", h.amount, h.received_by_id, h.created_at
        h.save()
        lines.append(Entry(
            company_id=h.company_id, driver_id=h.driver_id, kind="handed_over", amount=-h.amount, handover_id=h.pk,
            actor_id=h.received_by_id, note=h.note, created_at=h.created_at,
        ))
    lines.sort(key=lambda e: e.created_at)
    Entry.objects.bulk_create(lines, batch_size=500)


class Migration(migrations.Migration):
    dependencies = [("core", "0013_cash_ledger")]
    operations = [migrations.RunPython(open_the_book, migrations.RunPython.noop)]
