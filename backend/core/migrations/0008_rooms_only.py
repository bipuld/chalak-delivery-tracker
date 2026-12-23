import django.db.models.deletion
from django.db import migrations, models


class Migration(migrations.Migration):
    """Apart from 0007, because PostgreSQL does not change a table right after filling it."""

    dependencies = [("core", "0007_everyone_talks")]

    operations = [
        migrations.RemoveIndex("message", "core_messag_driver__9cd521_idx"),
        migrations.RemoveField("message", "driver"),
        migrations.RemoveField("call", "driver"),
        migrations.DeleteModel("ThreadRead"),
        migrations.AlterField(
            "message", "room",
            models.ForeignKey(on_delete=django.db.models.deletion.CASCADE, related_name="messages", to="core.room"),
        ),
        migrations.AlterField(
            "call", "room",
            models.ForeignKey(on_delete=django.db.models.deletion.CASCADE, related_name="calls", to="core.room"),
        ),
        migrations.AddIndex("message", models.Index(fields=["room", "-id"], name="core_messag_room_id_dd1af5_idx")),
    ]
