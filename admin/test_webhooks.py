"""Webhook messages in the chosen language: every message the worker sends is recognized, both languages have its
words, and the worker stores the choice and sends in it. Also the names the worker gives what has none."""
import ast
import http.server
import itertools
import json
import re
import threading
import unittest
from pathlib import Path
from unittest.mock import patch

import webhooks
import worker

HERE = Path(__file__).resolve().parent
PLACEHOLDER = re.compile(r"\{(\w+)\}")


def samples(node):
    """Every text an expression can make, with "X" for a part only known when it runs."""
    if isinstance(node, ast.Constant) and isinstance(node.value, str):
        return [node.value]
    if isinstance(node, ast.BinOp) and isinstance(node.op, ast.Add):
        return [a + b for a, b in itertools.product(samples(node.left), samples(node.right))]
    if isinstance(node, ast.BinOp) and isinstance(node.op, ast.Mod) and isinstance(node.left, ast.Constant):
        return [node.left.value.replace("%s", "X")]
    return ["X"]


def sent_messages():
    """Every message text worker.py hands to a webhook: what cameras detect, the problems and their end, the test."""
    tree = ast.parse((HERE / "worker.py").read_text(encoding="utf-8"))
    texts = []
    for node in ast.walk(tree):
        if isinstance(node, ast.Assign) and any(isinstance(t, ast.Name) and t.id == "KINDS" for t in node.targets):
            texts += [value.value.replace("%s", "X") for value in node.value.values]
        if isinstance(node, ast.FunctionDef) and node.name == "health_problems":
            for inner in ast.walk(node):
                if (isinstance(inner, ast.Assign) and isinstance(inner.value, ast.Tuple)
                        and any(isinstance(t, ast.Subscript) and getattr(t.value, "id", "") == "problems" for t in inner.targets)):
                    for part in inner.value.elts:
                        if not (isinstance(part, ast.Constant) and part.value is None):
                            texts += samples(part)
        if (isinstance(node, ast.Call) and getattr(node.func, "id", "") == "send_notice" and len(node.args) > 3
                and isinstance(node.args[3], ast.Constant)):
            texts.append(node.args[3].value)
    return texts


def words(code):
    return json.loads((HERE / "locales" / (code + ".json")).read_text(encoding="utf-8"))


class EveryMessageIsRecognized(unittest.TestCase):
    def test_the_search_finds_the_messages(self):
        texts = sent_messages()
        self.assertIn("Er wordt aangebeld bij X.", texts)
        self.assertIn("X geeft weer beeld.", texts)
        self.assertIn("Dit is een testmelding van NestUnifi.", texts)
        self.assertGreaterEqual(len(texts), 12)

    def test_every_message_has_a_pattern(self):
        missing = [text for text in sent_messages() if not any(p.fullmatch(text) for _, p in webhooks.PATTERNS)]
        self.assertEqual(missing, [], "add a pattern to webhooks.py")


class Translate(unittest.TestCase):
    def test_english(self):
        self.assertEqual(webhooks.translate("Er wordt aangebeld bij Voordeur.", "en"), "The doorbell rang at Voordeur.")
        self.assertEqual(webhooks.translate("NestUnifi 2026.12.20 is beschikbaar. Draai sh install.sh opnieuw om bij te "
                                            "werken.", "en"), "NestUnifi 2026.12.20 is available. Run sh install.sh again to update.")

    def test_dutch_and_unknown_stay_as_they_are(self):
        self.assertEqual(webhooks.translate("Beweging bij Tuin.", "nl"), "Beweging bij Tuin.")
        self.assertEqual(webhooks.translate("Iets nieuws van upstream.", "en"), "Iets nieuws van upstream.")
        self.assertEqual(webhooks.translate("Beweging bij Tuin.", "fr"), "Beweging bij Tuin.")


class Words(unittest.TestCase):
    def test_every_code_has_words_with_its_parameters(self):
        for code in webhooks.LANGUAGES:
            table = words(code)
            for name, pattern in webhooks.PATTERNS:
                with self.subTest(language=code, event=name):
                    self.assertEqual(set(PLACEHOLDER.findall(table["event." + name])), set(pattern.groupindex))

    def test_no_words_for_codes_that_do_not_exist(self):
        known = {"event." + code for code in webhooks.CODES}
        self.assertEqual({key for key in words("en") if key.startswith("event.")} - known, set())

    def test_the_dutch_words_are_the_original_messages(self):
        for name, pattern in webhooks.PATTERNS:
            with self.subTest(event=name):
                self.assertTrue(pattern.fullmatch(PLACEHOLDER.sub("Tuin", words("nl")["event." + name])))


class Worker(unittest.TestCase):
    def test_the_choice_is_kept_only_once_made(self):
        base = {"url": "https://ntfy.example.com/deur", "events": ["chime"], "health": True}
        self.assertNotIn("language", worker.notice_settings(base))
        self.assertEqual(worker.notice_settings(dict(base, language="nl"))["language"], "nl")
        self.assertNotIn("language", worker.notice_settings(dict(base, language="klingon")))

    def test_messages_go_out_in_the_chosen_language(self):
        got = []

        class Receiver(http.server.BaseHTTPRequestHandler):
            def do_POST(self):
                got.append(json.loads(self.rfile.read(int(self.headers["Content-Length"]))))
                self.send_response(200)
                self.end_headers()

            def log_message(self, *args):
                pass

        with http.server.HTTPServer(("127.0.0.1", 0), Receiver) as server:
            threading.Thread(target=server.serve_forever, daemon=True).start()
            url = "http://127.0.0.1:%d/hook" % server.server_port
            worker.send_notice(url, "chime", "Voordeur", "Er wordt aangebeld bij Voordeur.", "Voordeur", language="en")
            worker.send_notice(url, "chime", "Voordeur", "Er wordt aangebeld bij Voordeur.", "Voordeur", language="nl")
            worker.send_notice(url, "chime", "Voordeur", "Er wordt aangebeld bij Voordeur.", "Voordeur")
            server.shutdown()
        self.assertEqual([m["message"] for m in got], ["The doorbell rang at Voordeur.", "Er wordt aangebeld bij Voordeur.",
                                                        "Er wordt aangebeld bij Voordeur."])
        self.assertEqual({(m["event"], m["camera"], m["text"] == m["message"] == m["content"]) for m in got},
                         {("chime", "Voordeur", True)})


class DefaultNames(unittest.TestCase):
    def test_unnamed_devices_are_named_in_the_pages_language(self):
        devices = [{"device_id": "enterprises/p/devices/a", "type": "DOORBELL", "name": ""},
                   {"device_id": "enterprises/p/devices/b", "type": "CAMERA", "name": "b"},
                   {"device_id": "enterprises/p/devices/c", "type": "CAMERA", "name": "Tuin"}]
        with patch.multiple(worker, inventory=lambda: devices, read=lambda path: {"cameras": []}):
            names = lambda language: [d["name"] for d in worker.available(language)["available"]]
            self.assertEqual(names("en"), ["Doorbell", "Camera", "Tuin"])
            self.assertEqual(names("nl"), ["Deurbel", "Camera", "Tuin"])
            self.assertEqual(names(None), ["Deurbel", "Camera", "Tuin"])  # A page that sends no language, as upstream's.

    def test_the_combined_view_title(self):
        self.assertEqual(worker.default_name("kind.mix", "en"), "Combined view")
        self.assertEqual(worker.default_name("kind.mix", "nl"), "Samengesteld beeld")
        self.assertEqual(worker.default_name("kind.mix", "<script>"), "Samengesteld beeld")

    def test_the_page_sends_its_language_where_the_worker_names_things(self):
        script = (HERE / "app.js").read_text(encoding="utf-8")
        self.assertEqual(len(re.findall(r'api\("discover"\)', script)), 0)
        self.assertEqual(len(re.findall(r'api\("discover", \{language: lang\}\)', script)), 2)
        self.assertIn('api("cast", {...(cam.trial ? {ids: cam.trial} : {id: cam.id}), address: choice.value, language: lang})',
                      script)


if __name__ == "__main__":
    unittest.main()
