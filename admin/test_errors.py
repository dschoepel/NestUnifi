"""Server messages get codes the page can translate: every message the worker or a Google call raises has one, and
every code has its words in both languages."""
import ast
import itertools
import json
import os
import re
import subprocess
import sys
import unittest
from pathlib import Path

import errors

HERE = Path(__file__).resolve().parent
RAISERS = {"worker.py": "Problem", "google_api.py": "Failure", "access.py": "Refused"}
PLACEHOLDER = re.compile(r"\{(\w+)\}")


def samples(node):
    """Every text an expression can make, with "X" for a part only known when it runs."""
    if isinstance(node, ast.Constant) and isinstance(node.value, str):
        return [node.value]
    if isinstance(node, ast.BinOp) and isinstance(node.op, ast.Add):
        return [a + b for a, b in itertools.product(samples(node.left), samples(node.right))]
    if isinstance(node, ast.BinOp) and isinstance(node.op, ast.Mod) and isinstance(node.left, ast.Constant):
        return [re.sub(r"%[ds]", "404", node.left.value)]
    if isinstance(node, ast.IfExp):
        return samples(node.body) + samples(node.orelse)
    return ["X"]


def raised(filename):
    """(line, text) for every message raised in a file, in each form it can take."""
    tree = ast.parse((HERE / filename).read_text(encoding="utf-8"))
    for node in ast.walk(tree):
        if (isinstance(node, ast.Raise) and isinstance(node.exc, ast.Call)
                and isinstance(node.exc.func, ast.Name) and node.exc.func.id == RAISERS[filename] and node.exc.args):
            for text in samples(node.exc.args[0]):
                if text != "X":  # Passing on a message raised elsewhere, such as str(exc).
                    yield node.lineno, text


def words(code):
    return json.loads((HERE / "locales" / (code + ".json")).read_text(encoding="utf-8"))


class EveryMessageHasACode(unittest.TestCase):
    def test_every_raised_message_is_recognized(self):
        missing = [(filename, line, text) for filename in RAISERS for line, text in raised(filename)
                   if not any(pattern.fullmatch(text) for _, pattern in errors.PATTERNS)]
        self.assertEqual(missing, [], "add a pattern to errors.py")

    def test_the_search_finds_the_messages(self):
        found = {text for filename in RAISERS for _, text in raised(filename)}
        self.assertIn("Vul een naam in.", found)
        self.assertIn("Google is vanaf dit systeem niet bereikbaar. Controleer de internetverbinding en probeer het "
                      "opnieuw.", found)
        self.assertGreater(len(found), 50)

    def test_every_google_step_has_a_code(self):
        tree = ast.parse((HERE / "google_api.py").read_text(encoding="utf-8"))
        steps = set()
        for node in ast.walk(tree):
            if (isinstance(node, ast.Assign) and any(isinstance(t, ast.Name) and t.id == "step" for t in node.targets)
                    and isinstance(node.value, ast.Constant)):
                steps.add(node.value.value)
            if (isinstance(node, ast.Call) and isinstance(node.func, ast.Name) and node.func.id in ("call", "grant")
                    and node.args and isinstance(node.args[0], ast.Constant)):
                steps.add(node.args[0].value)
        self.assertEqual(steps - set(errors.GOOGLE_STEPS), set())


class Identify(unittest.TestCase):
    def test_a_message_with_a_name(self):
        self.assertEqual(errors.identify("De bridge ontvangt geen video van Tuin."),
                         {"code": "noVideo", "params": {"name": "Tuin"}})

    def test_the_specific_pattern_wins(self):
        self.assertEqual(errors.identify("De bridge ontvangt geen video van Tuin. Controleer het livebeeld in Google "
                                         "Home en probeer het opnieuw.")["code"], "noVideoCheckHome")
        self.assertEqual(errors.identify("De testmelding is niet aangekomen (HTTP 404). Controleer het webadres."),
                         {"code": "notifyTestFailedStatus", "params": {"status": "404"}})
        self.assertEqual(errors.identify("De testmelding is niet aangekomen. Controleer het webadres.")["code"],
                         "notifyTestFailed")

    def test_a_google_step_becomes_a_code_and_googles_reason_is_kept(self):
        self.assertEqual(errors.identify("Meldingskanaal aanmaken is niet gelukt. Google meldt: Permission denied."),
                         {"code": "googleStepFailed", "params": {"step": "topic", "reason": "Permission denied."}})

    def test_unknown_text_or_step_keeps_its_message(self):
        self.assertEqual(errors.identify("Iets nieuws van upstream."), {})
        self.assertEqual(errors.identify("Iets nieuws is niet gelukt. Google meldt: nee"), {})
        self.assertEqual(errors.identify(None), {})
        self.assertEqual(errors.failure("Iets nieuws."), {"error": "Iets nieuws."})

    def test_the_answer_keeps_the_original_message(self):
        self.assertEqual(errors.failure("Vul een naam in."),
                         {"error": "Vul een naam in.", "code": "nameMissing", "params": {}})


class Words(unittest.TestCase):
    def test_codes_are_unique(self):
        self.assertEqual(len(errors.CODES), len(set(errors.CODES)))

    def test_every_code_has_words_with_its_parameters(self):
        for code in ("en", "nl"):
            table = words(code)
            for name, pattern in errors.PATTERNS:
                with self.subTest(language=code, error=name):
                    self.assertIn("error." + name, table)
                    self.assertEqual(set(PLACEHOLDER.findall(table["error." + name])), set(pattern.groupindex))
            for step in errors.GOOGLE_STEPS.values():
                self.assertIn("googleStep." + step, table)

    def test_no_words_for_codes_that_do_not_exist(self):
        table = words("en")
        known = {"error." + code for code in errors.CODES} | {"error.unreachable"}
        known |= {"googleStep." + step for step in errors.GOOGLE_STEPS.values()}
        self.assertEqual({key for key in table if key.split(".")[0] in ("error", "googleStep")} - known, set())

    def test_the_dutch_words_are_the_original_messages(self):
        """The Dutch page shows the same text as before, so each Dutch entry must fit its own pattern."""
        table = words("nl")
        for name, pattern in errors.PATTERNS:
            if name in ("notifyTestFailed", "castRefused"):  # Their patterns also allow upstream's longer forms.
                continue
            with self.subTest(error=name):
                text = PLACEHOLDER.sub(lambda m: "404" if m[1] in ("status", "seconds") else "Tuin", table["error." + name])
                if "{step}" in table["error." + name]:
                    text = table["error." + name].replace("{step}", "API's aanzetten").replace("{reason}", "nee")
                self.assertTrue(pattern.fullmatch(text), text)


class Startup(unittest.TestCase):
    def test_web_finds_errors_when_started_like_the_container_does(self):
        """runtime.py starts web.py with python3 -IB, which leaves the script's own directory off the path."""
        env = {key: value for key, value in os.environ.items() if key not in ("NESTUNIFI_LISTEN", "PYTHONPATH")}
        result = subprocess.run([sys.executable, "-IB", str(HERE / "web.py")], env=env, cwd="/",
                                capture_output=True, text=True, timeout=30)
        self.assertNotIn("ModuleNotFoundError", result.stderr)
        self.assertIn("NESTUNIFI_LISTEN", result.stderr)  # It got as far as reading its address.


if __name__ == "__main__":
    unittest.main()
