import os
import tempfile
from pathlib import Path
from unittest import mock

from django.test import SimpleTestCase

from config.settings import load_secret_files


class SecretFiles(SimpleTestCase):
    def test_a_file_becomes_a_setting(self):
        with tempfile.TemporaryDirectory() as folder, mock.patch.dict(os.environ, {"KEPT_ONE": "first"}):
            for name, text in {
                "PLAIN_ONE": "abc\n", "WITH_NAME": 'WITH_NAME="abc"\n', "KEPT_ONE": "second", "EMPTY_ONE": " \n", "note.txt": "x",
            }.items():
                (Path(folder) / name).write_text(text)
            load_secret_files(Path(folder))
            self.assertEqual(os.environ["PLAIN_ONE"], "abc")
            self.assertEqual(os.environ["WITH_NAME"], "abc")
            self.assertEqual(os.environ["KEPT_ONE"], "first")
            self.assertNotIn("EMPTY_ONE", os.environ)
            self.assertNotIn("note.txt", os.environ)

    def test_no_folder_is_fine(self):
        load_secret_files(Path("/nowhere/at/all"))
