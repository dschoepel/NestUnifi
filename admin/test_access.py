"""The admin account: the initial password, signing in, sessions, slowing down guesses and the reset."""
import json
import os
import subprocess
import sys
import tempfile
import time
import unittest
from pathlib import Path
from unittest.mock import patch

import access
import worker

FIRST = "from-dot-env"
OWN = "a password of my own"


class Account(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.dir = Path(tmp.name)
        for mock in (patch.multiple(access, ADMIN=self.dir, AUTH=self.dir / "auth.json", SESSIONS=self.dir / "sessions.json",
                                    LOCK=self.dir / "admin.lock", PUBLISHED=self.dir / "published.json", WEB=os.getgid()),
                     patch.dict(access.attempts, failed=0, until=0.0), patch("builtins.print"),
                     patch.dict(os.environ, NESTUNIFI_ADMIN_USER="Dana", NESTUNIFI_ADMIN_PASSWORD=FIRST)):
            mock.start()
            self.addCleanup(mock.stop)
        access.start()

    def claim(self, **changes):
        return access.handle("claim", dict({"user": "Dana", "password": FIRST, "new": OWN}, **changes))

    def login(self, password=OWN, user="Dana"):
        return access.handle("login", {"user": user, "password": password})

    def signed_in(self, token):
        return access.digest(token) in access.published()[1]

    def test_the_initial_password_only_leads_to_choosing_one(self):
        self.assertEqual(self.login(FIRST), {"initial": True})
        self.assertEqual(access.published(), ({"claimed": False, "ready": True}, {}))
        for new, why in ((None, "10 tot 128"), ("short", "10 tot 128"), ("x" * 129, "10 tot 128"), (FIRST, "ander wachtwoord")):
            with self.assertRaisesRegex(access.Refused, why):
                self.claim(new=new)
        self.assertFalse(access.AUTH.exists())
        self.assertTrue(self.signed_in(self.claim()["token"]))
        self.assertTrue(access.published()[0]["claimed"])
        with self.assertRaisesRegex(access.Refused, "Onjuist"):
            self.login(FIRST)
        with self.assertRaisesRegex(access.Refused, "al een beheerwachtwoord"):
            self.claim()
        self.assertTrue(self.signed_in(self.login(user=" dana ")["token"]))

    def test_without_an_initial_password_nobody_gets_in(self):
        with patch.dict(os.environ, NESTUNIFI_ADMIN_PASSWORD=""):
            access.start()
            self.assertEqual(access.published()[0], {"claimed": False, "ready": False})
            for attempt in (lambda: self.login(""), lambda: self.claim(password="")):
                with self.assertRaisesRegex(access.Refused, "beginwachtwoord"):
                    attempt()

    def test_wrong_answers_do_not_say_what_was_wrong(self):
        for stage in ("initial", "chosen"):
            right = FIRST if stage == "initial" else OWN
            for user, password in (("Dana", "wrong"), ("other", right), (None, None), ("Dana", "\ud800"), ("Dana", "x" * 5000)):
                access.attempts["failed"] = 0
                with self.assertRaisesRegex(access.Refused, "^Onjuiste gebruikersnaam of onjuist wachtwoord"):
                    self.login(password, user)
            access.attempts["failed"] = 0
            if stage == "initial":
                self.claim()

    def test_guessing_is_slowed_down(self):
        self.claim()
        for _ in range(access.MISSES):
            with self.assertRaisesRegex(access.Refused, "Onjuist"):
                self.login("wrong")
        with self.assertRaisesRegex(access.Refused, "Te veel pogingen"):
            self.login()
        access.attempts["until"] = 0.0
        with self.assertRaisesRegex(access.Refused, "Onjuist"):
            self.login("wrong")
        with self.assertRaisesRegex(access.Refused, "Te veel pogingen"):  # One more miss costs a minute again.
            self.login()
        access.attempts["until"] = 0.0
        self.login()
        self.assertEqual(access.attempts["failed"], 0)

    def test_sessions_last_through_a_restart_until_they_end(self):
        one, two = self.claim()["token"], self.login()["token"]
        access.PUBLISHED.unlink()  # /run is empty after a restart.
        access.start()
        self.assertTrue(self.signed_in(one) and self.signed_in(two))
        access.handle("logout", {"sessions": [access.digest(one), "unknown", 7]})
        self.assertFalse(self.signed_in(one))
        self.assertTrue(self.signed_in(two))
        access.keep({access.digest(two): time.time() + 60})
        access.handle("renew", {"sessions": [access.digest(two), access.digest(one)]})
        self.assertFalse(self.signed_in(one))  # Renewing never brings a session back.
        self.assertGreater(access.published()[1][access.digest(two)], time.time() + access.LIFETIME - 60)
        access.write(access.SESSIONS, {access.digest(two): time.time() - 1})
        access.start()
        self.assertFalse(self.signed_in(two))

    def test_no_secret_is_stored_readable(self):
        token = self.claim()["token"]
        for path in self.dir.iterdir():
            for secret in (FIRST, OWN, token):
                self.assertNotIn(secret, path.read_text(), path.name)
        self.assertEqual(access.AUTH.stat().st_mode & 0o777, 0o600)
        self.assertEqual(access.SESSIONS.stat().st_mode & 0o777, 0o600)
        self.assertEqual(access.PUBLISHED.stat().st_mode & 0o777, 0o640)
        self.assertNotIn(json.loads(access.AUTH.read_text())["hash"], access.PUBLISHED.read_text())

    def test_reset_ends_everything_and_the_initial_password_counts_again(self):
        token = self.claim()["token"]
        access.reset()
        self.assertFalse(self.signed_in(token))
        self.assertEqual(self.login(FIRST), {"initial": True})
        with self.assertRaises(access.Refused):
            self.login()
        self.assertTrue(self.signed_in(self.claim(new="another password")["token"]))

    def test_only_reset_runs_from_the_command_line(self):
        done = subprocess.run([sys.executable, "-IB", access.__file__], cwd=self.dir, capture_output=True, text=True)
        self.assertNotEqual(done.returncode, 0)
        self.assertIn("access.py reset", done.stderr)

    def test_a_backup_holds_no_account(self):
        self.assertFalse([name for name in worker.BACKUP if "auth" in name or "session" in name])

    def test_the_worker_passes_these_actions_on(self):
        self.assertEqual(worker.dispatch({"action": "login", "user": "Dana", "password": FIRST}), {"initial": True})
        with self.assertRaisesRegex(worker.Problem, "Onjuist"):
            worker.dispatch({"action": "login"})


if __name__ == "__main__":
    unittest.main()
