"""The page's words: both languages complete and alike, every word in use, and the files served and shipped."""
import json
import re
import unittest
from pathlib import Path

import web

HERE = Path(__file__).resolve().parent
LOCALES = HERE / "locales"
LANGUAGES = ("en", "nl")
PLURALS = (".zero", ".one", ".two", ".few", ".many", ".other")
# Keys the code builds instead of naming them, by prefix. Each one belongs to a documented family.
DYNAMIC = ()
PLACEHOLDER = re.compile(r"\{(\w+)\}")
CALL = re.compile(r"""(?<![\w.$])t\(\s*["']([^"']+)["']""")
ATTRIBUTE = re.compile(r"""data-i18n(?:-title|-aria-label)?=["']([^"']+)["']""")


def unique(pairs):
    seen = {}
    for key, value in pairs:
        if key in seen:
            raise ValueError("duplicate key " + key)
        seen[key] = value
    return seen


def load(code):
    return json.loads((LOCALES / (code + ".json")).read_text(encoding="utf-8"), object_pairs_hook=unique)


def family(key):
    """A plural form counts as its base key."""
    for suffix in PLURALS:
        if key.endswith(suffix):
            return key[:-len(suffix)]
    return key


def used():
    keys = set(CALL.findall((HERE / "app.js").read_text(encoding="utf-8")))
    return keys | set(ATTRIBUTE.findall((HERE / "index.html").read_text(encoding="utf-8")))


class Dictionaries(unittest.TestCase):
    def setUp(self):
        self.words = {code: load(code) for code in LANGUAGES}

    def test_flat_text_without_blanks(self):
        for code, table in self.words.items():
            for key, value in table.items():
                with self.subTest(language=code, key=key):
                    self.assertIsInstance(value, str)
                    self.assertTrue(value.strip())
                    self.assertRegex(key, r"^[a-z][A-Za-z0-9]*(\.[a-z][A-Za-z0-9]*)+$")

    def test_both_languages_have_the_same_keys(self):
        self.assertEqual(set(self.words["en"]) - set(self.words["nl"]), set(), "missing in nl.json")
        self.assertEqual(set(self.words["nl"]) - set(self.words["en"]), set(), "missing in en.json")

    def test_both_languages_use_the_same_placeholders(self):
        for key in self.words["en"].keys() & self.words["nl"].keys():
            with self.subTest(key=key):
                self.assertEqual(set(PLACEHOLDER.findall(self.words["en"][key])),
                                 set(PLACEHOLDER.findall(self.words["nl"][key])))

    def test_a_plural_has_an_other_form(self):
        for key in self.words["en"]:
            if family(key) != key:
                with self.subTest(key=key):
                    self.assertIn(family(key) + ".other", self.words["en"])

    def test_every_word_the_page_asks_for_exists(self):
        families = {family(key) for key in self.words["en"]}
        self.assertEqual({key for key in used() if key not in families}, set())

    def test_every_word_is_in_use(self):
        asked = used()
        unused = {key for key in self.words["en"]
                  if family(key) not in asked and not any(key.startswith(prefix) for prefix in DYNAMIC)}
        self.assertEqual(unused, set())


class Shipping(unittest.TestCase):
    def test_the_page_can_fetch_each_language(self):
        for code in LANGUAGES:
            self.assertEqual(web.STATIC["/locales/%s.json" % code],
                             ("locales/%s.json" % code, "application/json; charset=utf-8"))

    def test_the_image_contains_the_languages(self):
        self.assertIn("COPY admin/locales /app/locales", (HERE.parent / "Dockerfile").read_text(encoding="utf-8"))
        self.assertIn("!admin/locales/*.json", (HERE.parent / ".dockerignore").read_text(encoding="utf-8").split())


if __name__ == "__main__":
    unittest.main()
