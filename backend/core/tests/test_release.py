from unittest import mock

from django.core.cache import cache
from django.test import SimpleTestCase, override_settings

from core import release

from .test_api import client


@override_settings(APP_RELEASES="someone/thing")
class NewestApp(SimpleTestCase):
    def setUp(self):
        cache.clear()

    def ask(self, address=None, error=None):
        door = mock.MagicMock()
        door.return_value.getresponse.return_value.getheader.return_value = address
        door.return_value.request.side_effect = error
        with mock.patch.object(release.http.client, "HTTPSConnection", door):
            return client().get("/api/app/").data, door

    def test_the_number_comes_from_the_release(self):
        data, _ = self.ask("https://github.com/someone/thing/releases/tag/app-12")
        self.assertEqual(data, {"build": 12, "url": "https://github.com/someone/thing/releases/download/app-12/chalak.apk"})
        self.assertFalse(self.ask("anything")[1].called)  # remembered

    def test_one_link_for_every_device(self):
        self.ask("https://github.com/someone/thing/releases/tag/app-12")
        go = lambda agent: client().get("/get/", HTTP_USER_AGENT=agent)["Location"]
        self.assertEqual(go("Mozilla/5.0 (Linux; Android 15) Chrome/140"), "https://github.com/someone/thing/releases/download/app-12/chalak.apk")
        self.assertEqual(go("Mozilla/5.0 (iPhone; CPU iPhone OS 19_0)"), "/")

    def test_no_release_or_another_kind(self):
        self.assertEqual(self.ask("https://github.com/someone/thing/releases")[0]["build"], 0)
        cache.clear()
        self.assertEqual(self.ask("https://github.com/someone/thing/releases/tag/v2")[0]["build"], 0)

    def test_without_github_the_last_answer_stays(self):
        self.ask("https://github.com/someone/thing/releases/tag/app-12")
        cache.delete("app-release")
        self.assertEqual(self.ask(error=OSError())[0]["build"], 12)

    @override_settings(APP_RELEASES="")
    def test_switched_off(self):
        self.assertEqual(self.ask("x")[0]["build"], 0)
