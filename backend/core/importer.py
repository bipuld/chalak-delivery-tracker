"""Many deliveries at once, from a spreadsheet saved as CSV."""
import csv
import io

from django.db import transaction

from . import services
from .serializers import DeliverySerializer

MAX_ROWS = 500
COLUMNS = {
    "customer_name": ("name", "customer", "customer name", "customer_name", "नाम"),
    "customer_phone": ("phone", "mobile", "customer phone", "customer_phone", "फोन"),
    "address": ("address", "ठेगाना"),
    "cod_amount": ("cash", "cod", "amount", "cash on delivery (rs)", "रकम"),
    "notes": ("notes", "note", "टिपोट"),
    "lat": ("lat", "latitude"),
    "lng": ("lng", "lon", "longitude"),
    "scheduled_for": ("date", "scheduled for", "मिति"),
    "urgent": ("urgent",),
}


def read(text, context):
    """(serializers ready to save, errors as {"row", "message"})"""
    reader = csv.DictReader(io.StringIO(text.lstrip("\ufeff")))
    names = {}
    for field, titles in COLUMNS.items():
        for title in reader.fieldnames or []:
            if (title or "").strip().lower() in titles:
                names[field] = title
    missing = [f for f in ("customer_name", "customer_phone", "address") if f not in names]
    if missing:
        wanted = ", ".join(COLUMNS[f][0] for f in missing)
        return [], [{"row": 1, "message": f"Missing columns: {wanted}"}]
    ready, errors = [], []
    try:
        for number, row in enumerate(reader, start=2):
            data = {f: (row.get(title) or "").strip() for f, title in names.items()}
            if not any(data.values()):
                continue
            if len(ready) + len(errors) >= MAX_ROWS:
                return [], [{"row": number, "message": f"At most {MAX_ROWS} rows at a time."}]
            data["customer_phone"] = data["customer_phone"].replace(" ", "").replace("-", "")
            data = {f: v.replace(",", "") if f == "cod_amount" else v for f, v in data.items() if v}
            data["urgent"] = data.get("urgent", "").lower() in ("1", "yes", "y", "true", "x")
            serializer = DeliverySerializer(data=data, context=context)
            if serializer.is_valid():
                ready.append(serializer)
            else:
                field, problems = next(iter(serializer.errors.items()))
                errors.append({"row": number, "message": f"{COLUMNS.get(field, [field])[0]}: {problems[0]}"})
    except csv.Error as e:
        return [], [{"row": reader.line_num, "message": str(e)}]
    if not ready and not errors:
        errors.append({"row": 2, "message": "The file has no rows."})
    return ready, errors


@transaction.atomic
def save(rows, actor):
    for serializer in rows:
        services.created(serializer.save(company=actor.company), actor)
