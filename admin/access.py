"""The admin account and the sessions of the browsers that signed in with it.

The worker runs this: it alone can read the private directory. The web process faces the network and runs as a user
of its own, so it gets only what it needs to recognize a session: PUBLISHED, with whether there is an account and the
SHA-256 of each session's token. It reads that file for every request, so it never waits for the worker, which
handles one request at a time.

The owner names the account in .env, with an initial password. That password stays readable there, so it opens nothing:
it only lets its owner choose the real one, once. After that .env no longer matters. When the password is forgotten,
docker exec nestunifi python3 -IB /app/access.py reset
makes the initial one count again.
"""
import fcntl
import hashlib
import hmac
import json
import os
import secrets
import sys
import tempfile
import time
from pathlib import Path

ADMIN = Path("private/admin")
AUTH = ADMIN / "auth.json"  # The user name and the hash of the chosen password. Without it there is no account yet.
SESSIONS = ADMIN / "sessions.json"
LOCK = ADMIN / "admin.lock"  # The worker holds it during every request.
PUBLISHED = Path("/run/control/access.json")
WEB = 10004  # The user the web process runs as.
ACTIONS = {"claim", "login", "logout", "renew"}
LIFETIME = 30 * 24 * 3600
MISSES = 5  # After this many wrong answers every further one costs a minute, whoever is guessing.
attempts = {"failed": 0, "until": 0.0}


class Refused(Exception):
    pass


def initial():
    """The user name and initial password from .env."""
    return os.environ.get("NESTUNIFI_ADMIN_USER", "").strip() or "admin", os.environ.get("NESTUNIFI_ADMIN_PASSWORD", "")


def digest(token):
    return hashlib.sha256(token.encode()).hexdigest()


def write(path, value, group=None):
    """Write atomically, for this process only or also for the group to read."""
    with tempfile.NamedTemporaryFile(dir=path.parent, mode="w", delete=False) as f:
        tmp = Path(f.name)
        try:
            json.dump(value, f)
            if group is not None:
                os.fchown(f.fileno(), -1, group)
                os.fchmod(f.fileno(), 0o640)
            f.flush()
            os.fsync(f.fileno())
            os.replace(tmp, path)
        finally:
            tmp.unlink(missing_ok=True)


def sessions():
    """The sessions that have not expired: the hash of each token with the moment it ends."""
    try:
        known = json.loads(SESSIONS.read_text())
        return {k: v for k, v in known.items() if v > time.time()}
    except (OSError, ValueError, AttributeError, TypeError):
        return {}


def keep(known):
    write(SESSIONS, known)
    publish(known)


def publish(known):
    write(PUBLISHED, {"claimed": AUTH.exists(), "ready": bool(initial()[1]), "sessions": known}, WEB)


def published():
    """What the web process may know. Raises when the worker has not written it yet."""
    state = json.loads(PUBLISHED.read_text())
    return {"claimed": state["claimed"], "ready": state["ready"]}, state["sessions"]


def scrypt(password, salt, n=2**15, r=8, p=1):
    return hashlib.scrypt(password.encode("utf-8", "replace"), salt=bytes.fromhex(salt), n=n, r=r, p=p, maxmem=256 * r * n, dklen=32).hex()


def announce():
    if initial()[1]:
        print("NestUnifi: sign in to the admin page with NESTUNIFI_ADMIN_USER and NESTUNIFI_ADMIN_PASSWORD from .env "
              "to choose your password.", flush=True)
    else:
        print("NestUnifi: the admin page is closed until NESTUNIFI_ADMIN_PASSWORD is set in .env.", flush=True)


def start():
    """Before the first request: let the web process know the sessions, and say how to begin."""
    publish(sessions())
    if not AUTH.exists():
        announce()


def check(right, message):
    """Count wrong answers. The worker handles one request at a time, so nobody gets several guesses in at once."""
    if right:
        attempts["failed"] = 0
        return
    attempts["failed"] += 1
    if attempts["failed"] >= MISSES:
        attempts["until"] = time.monotonic() + 60
    raise Refused(message)


def begin(known):
    token = secrets.token_urlsafe(32)
    keep(dict(known, **{digest(token): int(time.time()) + LIFETIME}))
    return {"token": token}


def handle(action, req):
    if action in ("logout", "renew"):
        ids, known = req.get("sessions"), sessions()
        ids = [i for i in ids if isinstance(i, str) and i in known] if isinstance(ids, list) else []
        for i in ids:
            if action == "logout":
                del known[i]
            else:
                known[i] = int(time.time()) + LIFETIME
        if ids:
            keep(known)
        return {}
    if action == "claim" and AUTH.exists():
        raise Refused("Er is al een beheerwachtwoord ingesteld. Meld je daarmee aan.")
    wait = attempts["until"] - time.monotonic()
    if wait > 0:
        raise Refused("Te veel pogingen. Probeer het over %d seconden opnieuw." % (wait + 1))
    user, password, new = (v if isinstance(v, str) else "" for v in (req.get("user"), req.get("password"), req.get("new")))
    same = lambda a, b: hmac.compare_digest(a.encode("utf-8", "replace"), b.encode("utf-8", "replace"))
    named = lambda name: same(user.strip().casefold(), name.casefold())
    wrong = "Onjuiste gebruikersnaam of onjuist wachtwoord."
    if AUTH.exists():
        stored = json.loads(AUTH.read_text())
        right = len(password) <= 128 and same(scrypt(password, stored["salt"], stored["n"], stored["r"], stored["p"]), stored["hash"])
        check(right and named(stored["user"]), wrong)
        return begin(sessions())
    name, first = initial()
    if not first:
        raise Refused("Er is nog geen beginwachtwoord ingesteld. Zet NESTUNIFI_ADMIN_PASSWORD in .env en start NestUnifi opnieuw.")
    right = same(password, first)
    check(right and named(name), wrong)
    if action == "login":
        return {"initial": True}  # No session yet: the page now asks for a password of the owner's own.
    if not 10 <= len(new) <= 128:
        raise Refused("Kies een wachtwoord van 10 tot 128 tekens.")
    if same(new, first):
        raise Refused("Kies een ander wachtwoord dan het beginwachtwoord.")
    cost, salt = {"n": 2**15, "r": 8, "p": 1}, secrets.token_hex(16)
    write(AUTH, dict(cost, user=name, salt=salt, hash=scrypt(new, salt, **cost)))
    return begin({})  # Sessions from an earlier account end here.


def reset():
    """Forget the chosen password and end every session. The initial password from .env counts again."""
    with LOCK.open("a") as lock:
        fcntl.flock(lock, fcntl.LOCK_EX)
        for path in (AUTH, SESSIONS):
            path.unlink(missing_ok=True)
        publish({})
        announce()


if __name__ == "__main__":
    if sys.argv[1:] != ["reset"]:
        raise SystemExit("Usage: docker exec nestunifi python3 -IB /app/access.py reset")
    os.umask(0o077)
    reset()
