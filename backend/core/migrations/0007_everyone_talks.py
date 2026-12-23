import django.db.models.deletion
from django.conf import settings
from django.db import migrations, models


def fill_rooms(apps, schema_editor):
    """Every driver's conversation with the office becomes a room."""
    Room, Message, Call = (apps.get_model("core", m) for m in ("Room", "Message", "Call"))
    ThreadRead, Mark = apps.get_model("core", "ThreadRead"), apps.get_model("core", "Mark")
    rooms = {}

    def room(driver):
        if driver.pk not in rooms:
            rooms[driver.pk] = Room.objects.create(company_id=driver.company_id, kind="office", driver=driver)
        return rooms[driver.pk]

    for model in (Message, Call):
        for row in model.objects.select_related("driver").iterator():
            row.room = room(row.driver)
            row.save(update_fields=["room"])
    for r in ThreadRead.objects.select_related("driver"):
        Mark.objects.create(user_id=r.user_id, room=room(r.driver), read_id=r.last_id, got_id=r.last_id)


USER = settings.AUTH_USER_MODEL
CASCADE = django.db.models.deletion.CASCADE


class Migration(migrations.Migration):
    dependencies = [("core", "0006_message_media")]

    operations = [
        migrations.CreateModel(
            name="Room",
            fields=[
                ("id", models.BigAutoField(auto_created=True, primary_key=True, serialize=False, verbose_name="ID")),
                ("kind", models.CharField(choices=[("office", "Office"), ("direct", "Direct"), ("team", "Team")], max_length=6)),
                ("company", models.ForeignKey(on_delete=CASCADE, related_name="rooms", to="core.company")),
                ("driver", models.ForeignKey(null=True, on_delete=CASCADE, related_name="+", to=USER)),
                ("a", models.ForeignKey(null=True, on_delete=CASCADE, related_name="+", to=USER)),
                ("b", models.ForeignKey(null=True, on_delete=CASCADE, related_name="+", to=USER)),
            ],
            options={
                "constraints": [
                    models.UniqueConstraint(fields=("driver",), name="one_office_room"),
                    models.UniqueConstraint(fields=("a", "b"), name="one_direct_room"),
                    models.UniqueConstraint(condition=models.Q(("kind", "team")), fields=("company",), name="one_team_room"),
                ],
            },
        ),
        migrations.CreateModel(
            name="Mark",
            fields=[
                ("id", models.BigAutoField(auto_created=True, primary_key=True, serialize=False, verbose_name="ID")),
                ("got_id", models.BigIntegerField(default=0)),
                ("read_id", models.BigIntegerField(default=0)),
                ("user", models.ForeignKey(on_delete=CASCADE, related_name="marks", to=USER)),
                ("room", models.ForeignKey(on_delete=CASCADE, related_name="marks", to="core.room")),
            ],
            options={"constraints": [models.UniqueConstraint(fields=("user", "room"), name="one_mark")]},
        ),
        migrations.AddField("user", "last_seen", models.DateTimeField(editable=False, null=True)),
        migrations.AddField("message", "media_name", models.CharField(blank=True, max_length=150)),
        migrations.AddField("message", "media_size", models.PositiveIntegerField(default=0)),
        migrations.AlterField(
            "message", "media",
            models.CharField(blank=True, choices=[("photo", "Photo"), ("video", "Video"), ("file", "File")], max_length=5),
        ),
        migrations.AddField("message", "room", models.ForeignKey(null=True, on_delete=CASCADE, related_name="messages", to="core.room")),
        migrations.AddField("call", "room", models.ForeignKey(null=True, on_delete=CASCADE, related_name="calls", to="core.room")),
        migrations.RunPython(fill_rooms, migrations.RunPython.noop),
    ]
