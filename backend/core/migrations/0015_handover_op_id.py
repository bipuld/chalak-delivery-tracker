import uuid

from django.db import migrations, models


class Migration(migrations.Migration):
    dependencies = [("core", "0014_open_the_cash_book")]
    operations = [
        migrations.AlterField(
            model_name="cashhandover", name="op_id", field=models.UUIDField(default=uuid.uuid4, editable=False, unique=True)
        ),
    ]
