"""Camera management for browsers on the local network."""
import hmac
import ipaddress
import json
import os
import re
import socket
import socketserver
import sys
import time
import urllib.error
import urllib.request
from http.server import BaseHTTPRequestHandler
from pathlib import Path
from urllib.parse import urlsplit

sys.path.insert(0, str(Path(__file__).resolve().parent))  # python -I leaves the script directory out
import access
from errors import failure

ASSETS = Path(__file__).resolve().parent
CONTROL = "/run/control/control.sock"
MEDIA = "http://127.0.0.1:8888/"
MEDIA_KEY = os.environ.get("NESTUNIFI_HLS_KEY", "")
# Host names the owner reaches this page by, for example behind an own reverse proxy.
NAMES = {name.strip().lower() for name in os.environ.get("NESTUNIFI_HOSTNAMES", "").split(",") if name.strip()}
ACTIONS = {"list", "discover", "test", "rename", "add", "profile", "password", "sound", "remove", "pause", "view", "motiontest", "mix", "mixadd",
           "castlist", "cast", "caststop", "setup", "client", "project", "consent", "code", "backup", "restore", "notify", "notifytest", "diagnose"}
# What a visitor can do without having signed in. See access.py.
OPEN = {"access", "claim", "login", "logout"}
PAUSE = 1.0  # Seconds a wrong password waits for its answer.
# Google returns the browser to /oauth2callback with the code in the query. The page itself hands it in.
STATIC = {"/": ("index.html", "text/html; charset=utf-8"), "/oauth2callback": ("index.html", "text/html; charset=utf-8"),
          "/app.css": ("app.css", "text/css"), "/app.js": ("app.js", "text/javascript")}
for asset in (ASSETS / "assets").glob("*.svg"):
    STATIC["/assets/" + asset.name] = ("assets/" + asset.name, "image/svg+xml")
STATIC["/assets/figtree.woff2"] = ("assets/figtree.woff2", "font/woff2")
STATIC["/assets/hls.light.min.js"] = ("assets/hls.light.min.js", "text/javascript")
# The page's words in each language.
for locale in (ASSETS / "locales").glob("*.json"):
    STATIC["/locales/" + locale.name] = ("locales/" + locale.name, "application/json; charset=utf-8")
LIVE = re.compile(r"/live/((?:watch-)?cam-[a-z0-9-]+|mix)/([A-Za-z0-9_-]+\.(?:m3u8|ts))")
# A cast device plays a stream only when any website may read it. So it gets an address of its own that holds a
# key no website can guess, and the address the page itself plays stays closed to other websites.
CAST = re.compile(r"/cast/((?:watch-)?cam-[a-z0-9-]+|mix)/([0-9a-f]{64})/([A-Za-z0-9_-]+\.(?:m3u8|ts))")
# Every camera has a private listener inside the container, numbered 1 to 254, that gives its latest image.
STILL = re.compile(r"/snapshot/([1-9]\d{0,2})\.jpg(?:\?\d{1,16})?")
STILL_SOURCE = "http://127.0.0.%d/trigger/snapshot"
direct = urllib.request.build_opener(urllib.request.ProxyHandler({}))  # The media server is in this container.


def cast_key(path):
    """What stands in a path's cast address. The worker makes the same from the same secret."""
    return hmac.new(MEDIA_KEY.encode(), path.encode(), "sha256").hexdigest()


def held_back(playlist, hold=6.0):
    """A cast device plays a live stream a few seconds behind its newest piece. With short pieces it then waits for
    the next one time after time, and shows that it is loading. Leaving the newest pieces out of its playlist keeps
    it this many seconds further back, at the cost of as much delay."""
    lines = playlist.decode("utf-8", "replace").split("\n")
    ends = [i for i, line in enumerate(lines) if line and not line.startswith("#")]
    lengths = [float(line[8:].split(",")[0]) for line in lines if line.startswith("#EXTINF:")]
    if not ends or len(lengths) != len(ends):  # The list of streams, not a playlist of pieces.
        return playlist
    keep, hidden = len(ends), 0.0
    while keep > 1 and hidden < hold:
        keep -= 1
        hidden += lengths[keep]
    return "\n".join(lines[:ends[keep - 1] + 1]).encode() + b"\n"


def ask(message, timeout=200):
    """The worker's answer to a request."""
    with socket.socket(socket.AF_UNIX) as conn:
        conn.settimeout(timeout)
        conn.connect(CONTROL)
        conn.sendall(json.dumps(message).encode()+b"\n")
        conn.shutdown(socket.SHUT_WR)
        with conn.makefile("rb") as incoming:
            return json.loads(incoming.readline(256*1024))


class Handler(BaseHTTPRequestHandler):
    server_version = "NestUnifi"

    def log_message(self, *args):
        pass

    def reply(self, status, data=b"", mime="application/json", shared=False, cookie=None):
        if not isinstance(data, bytes):
            data = json.dumps(data).encode()
        self.send_response(status)
        if cookie is not None:
            self.send_header("Set-Cookie", cookie)
        self.send_header("Content-Type", mime)
        self.send_header("Content-Length", str(len(data)))
        self.send_header("Cache-Control", "no-store")
        if shared:
            self.send_header("Access-Control-Allow-Origin", "*")
        self.send_header("X-Content-Type-Options", "nosniff")
        self.send_header("Referrer-Policy", "no-referrer")
        self.send_header("Content-Security-Policy", "default-src 'self'; media-src 'self' blob:; object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'")
        self.end_headers()
        self.wfile.write(data)

    def local(self):
        """A first barrier before the sign-in: visitors that are not on the public internet (the home network, a
        VPN, this system itself) and that address the page by IP or by a listed name.

        A page elsewhere on the web can point a host name of its own at this address and reach it through the
        visitor's browser. Such a request carries that name, so an unknown name is refused. Behind a reverse proxy
        every visitor has the proxy's address, so this check is never the only protection.
        """
        host = urlsplit("//" + self.headers.get("Host", "")).hostname or ""
        try:
            ipaddress.ip_address(host)
        except ValueError:
            if host != "localhost" and host not in NAMES:
                return False
        return not ipaddress.ip_address(self.client_address[0]).is_global

    def cookie(self, value, lifetime):
        """The session cookie has a name of its own for each scheme and port. Browsers share cookies between the
        ports of an address, and never let a page over http replace a Secure cookie. With one name, a second
        NestUnifi on this system or an earlier visit over https would end this session, or keep it from starting."""
        origin = urlsplit(self.headers.get("Origin") or "")
        secure = origin.scheme == "https"
        return "nestunifi-%s%d=%s; Max-Age=%d; Path=/; HttpOnly; SameSite=Strict%s" % (
            "s" if secure else "", origin.port or (443 if secure else 80), value, lifetime, "; Secure" if secure else "")

    def sessions(self):
        """This browser's sessions that have not ended: the token of each, with its hash and the moment it ends.

        Browsers also send the cookies of other apps on this address, whatever their port. Python's cookie parser
        drops everything after a value it cannot read, so only our own pairs are looked up. The value is the secret;
        any of our names may carry it. Without the worker's list nobody is signed in."""
        try:
            known = access.published()[1]
        except (OSError, ValueError, KeyError, TypeError):
            return {}
        found = {}
        for pair in ";".join(self.headers.get_all("Cookie") or []).split(";"):
            name, _, token = pair.strip().partition("=")
            if name.startswith("nestunifi-"):
                name = access.digest(token)
                if known.get(name, 0) > time.time():
                    found[token] = (name, known[name])
        return found

    def sign_in(self, action, body):
        """The actions around a session. The token goes to the browser only as a cookie that scripts cannot read."""
        mine = self.sessions()
        if action == "access":
            try:
                state = access.published()[0]
            except (OSError, ValueError, KeyError, TypeError):
                return self.reply(503, failure("De beheerservice is niet bereikbaar. Vernieuw het overzicht."))
            cookie = None
            for token, (name, ends) in list(mine.items())[:1]:
                if ends - time.time() < access.LIFETIME - 86400:  # A visit makes the session last again, once a day.
                    try:
                        if ask({"action": "renew", "sessions": [name]}, 3)["ok"]:
                            cookie = self.cookie(token, access.LIFETIME)
                    except (ValueError, OSError):
                        pass  # The worker is busy. The next visit tries again.
            return self.reply(200, dict(state, signed_in=bool(mine)), cookie=cookie)
        fields = {"sessions": [name for name, _ in mine.values()]} if action == "logout" else {
            k: body.get(k) for k in ("user", "password", "new")}
        try:
            response = ask(dict(fields, action=action))
        except (ValueError, OSError):
            return self.reply(503, failure("De beheerservice is niet bereikbaar. Vernieuw het overzicht."))
        if not response["ok"]:
            time.sleep(PAUSE)
            return self.reply(409, failure(response["error"]))
        if action == "logout":
            return self.reply(200, {}, cookie=self.cookie("", 0))
        token = response["result"].pop("token", None)
        self.reply(200, response["result"], cookie=token and self.cookie(token, access.LIFETIME))

    def refuse(self):
        # A page without the dictionaries, so it says it in both languages.
        self.reply(403, ("Open NestUnifi from your home network at this system's IP address. If you use a host name of "
                         "your own, add it to NESTUNIFI_HOSTNAMES.\n\n"
                         "Open NestUnifi vanaf je thuisnetwerk via het IP-adres van dit systeem. Gebruik je een eigen "
                         "hostnaam, zet die dan in NESTUNIFI_HOSTNAMES.\n").encode(), "text/plain; charset=utf-8")

    def video(self, camera, part, shared=False):
        request = urllib.request.Request(MEDIA + camera + "/" + part, headers={"Authorization": "Bearer " + MEDIA_KEY})
        try:
            with direct.open(request, timeout=20) as source:
                data = source.read()
                self.reply(200, held_back(data) if shared and part.endswith(".m3u8") else data,
                           source.headers.get_content_type(), shared)
        except urllib.error.HTTPError as exc:
            exc.close()
            self.reply(exc.code, {})
        except OSError:
            self.reply(502, {})

    def still(self, number):
        try:
            with direct.open(STILL_SOURCE % number, timeout=20) as source:
                self.reply(200, source.read(4 << 20), "image/jpeg")
        except urllib.error.HTTPError as exc:  # The camera has no image now.
            exc.close()
            self.reply(502, {})
        except OSError:  # The camera is not running.
            self.reply(502, {})

    def do_GET(self):
        if not self.local():
            return self.refuse()
        match = LIVE.fullmatch(self.path)
        if match:
            if not self.sessions():
                return self.reply(401, {})
            return self.video(match[1], match[2])
        match = CAST.fullmatch(self.path)
        if match:
            if not MEDIA_KEY or not hmac.compare_digest(match[2], cast_key(match[1])):
                return self.reply(404, {})
            return self.video(match[1], match[3], True)
        match = STILL.fullmatch(self.path)
        if match and int(match[1]) <= 254:
            if not self.sessions():
                return self.reply(401, {})
            return self.still(int(match[1]))
        path = urlsplit(self.path).path
        if path not in STATIC or (path != self.path and path != "/oauth2callback"):
            return self.reply(404, {})
        filename, mime = STATIC[path]
        self.reply(200, (ASSETS/filename).read_bytes(), mime)

    def do_POST(self):
        if not self.local():
            return self.refuse()
        host = self.headers.get("Host", "")
        if (self.headers.get("Origin") not in ("http://"+host, "https://"+host) or
                self.headers.get("X-NestUnifi") != "1" or
                self.headers.get_content_type() != "application/json"):
            return self.reply(403, failure("Ongeldige herkomst."))
        try:
            size = int(self.headers.get("Content-Length", "0"))
            if not 0 < size <= (200 * 1024 if self.path == "/api/restore" else 4096):
                return self.reply(400, {})
            body = json.loads(self.rfile.read(size))
            if not isinstance(body, dict):
                return self.reply(400, {})
        except (TypeError, ValueError):
            return self.reply(400, {})
        action = self.path.removeprefix("/api/")
        if self.path != "/api/"+action or action not in ACTIONS | OPEN:
            return self.reply(404, {})
        if action in OPEN:
            return self.sign_in(action, body)
        if not self.sessions():
            return self.reply(401, failure("Meld je aan om verder te gaan."))
        try:
            response = ask(dict(body, action=action, origin=self.headers["Origin"]))
        except (ValueError, OSError):
            return self.reply(503, failure("De beheerservice is niet bereikbaar. Vernieuw het overzicht."))
        if not response["ok"]:
            return self.reply(409, failure(response["error"]))
        self.reply(200, response["result"])


class Web(socketserver.ThreadingMixIn, socketserver.TCPServer):
    daemon_threads = True
    allow_reuse_address = True
    request_queue_size = 128


if __name__ == "__main__":
    address, port = os.environ["NESTUNIFI_LISTEN"].rsplit(":", 1)
    with Web((address, int(port)), Handler) as server:
        server.serve_forever()
