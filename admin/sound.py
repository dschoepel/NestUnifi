"""Put a sound track beside a camera's video: one that a recorder accepts, or one that a browser plays.

The media server runs this while someone reads such a path:
    sound.py run <path to publish> <path of the camera>    with G.711, for a recorder
    sound.py watch <path to publish> <path of the camera>  with AAC, for the admin page and cast devices
Someone on this system makes a test camera with sound, beside the camera itself, with:
    docker exec nestunifi python3 -IB /app/sound.py test "<name of the camera>"

The video packets pass through as they are, but in their right order. The sound is converted, and there is always sound:
silence takes its place while the camera gives none. So ffmpeg, which only decodes the sound, can stop, hang or start
over without the video or the recorder noticing.
"""
import base64
import json
import os
import re
import secrets
import select
import signal
import socket
import struct
import subprocess
import sys
import time
from collections import namedtuple
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))  # python -I leaves the script directory out
import mixer
from errors import identify

SERVER = ("127.0.0.1", 8554)
CONTROL = "/run/control/control.sock"
READY = 5  # Sound waits until there are this many pieces, so a late packet leaves no hole.
LATE = 15  # More than this and the sound would run behind the picture.
PATIENCE = 0.5  # Seconds the video waits for a packet that was lost on the way and is sent again.
FAR = 1000  # Packets. A larger jump in the numbers is a new start, not a packet that is early or late.
ALIVE = 10  # Seconds between signs of life: the media server drops a viewer it has not heard from for a minute.


class Broken(Exception):
    pass


def bites(data):
    """Whole pieces of G.711, and what is left."""
    end = len(data) - len(data) % 160
    return [data[at:at + 160] for at in range(0, end, 160)], data[end:]


def frames(data):
    """Whole frames of AAC without the header each has in a file, and what is left."""
    found = []
    while len(data) >= 7:
        size = (data[3] & 3) << 11 | data[4] << 3 | data[5] >> 5
        if data[0] != 0xff or size <= 7:
            raise Broken("no AAC")
        if len(data) < size:
            break
        found.append(data[7:size])
        data = data[size:]
    return found, data


# One piece of sound is one packet: `samples` at `rate` a second. `marks` tells whether every packet has the marker
# and `head` gives what comes before a piece in its packet.
Format = namedtuple("Format", "kind rate samples lines options split silence marks head")
RECORDER = Format(8, 8000, 160, ["a=rtpmap:8 PCMA/8000"], ["-c:a", "pcm_alaw", "-f", "alaw"], bites, b"\xd5" * 160,
                  False, lambda piece: b"")
BROWSER = Format(97, 48000, 1024, ["a=rtpmap:97 mpeg4-generic/48000/1", "a=fmtp:97 streamtype=5;profile-level-id=1;"
                                   "mode=AAC-hbr;sizelength=13;indexlength=3;indexdeltalength=3;config=1188"],
                 ["-c:a", "aac", "-b:a", "64k", "-f", "adts"], frames, b"\x01\x18\x20\x07",
                 True, lambda piece: struct.pack(">HH", 16, len(piece) << 3))


class Connection:
    """One RTSP connection to the media server, with the packets on the same connection."""
    def __init__(self, path, user, password):
        self.url = "rtsp://%s:%d/%s" % (*SERVER, path)
        basic = base64.b64encode((user + ":" + password).encode()).decode()
        self.head, self.session, self.number, self.data = "Authorization: Basic " + basic + "\r\n", "", 0, b""
        self.sock = socket.create_connection(SERVER, timeout=10)
        self.sock.setsockopt(socket.IPPROTO_TCP, socket.TCP_NODELAY, 1)

    def more(self):
        data = self.sock.recv(65536)
        if not data:
            raise Broken("connection closed")
        self.data += data

    def packets(self):
        """The complete packets received so far, each with its channel."""
        while len(self.data) >= 4 and self.data[:1] == b"$":
            size = 4 + int.from_bytes(self.data[2:4], "big")
            if len(self.data) < size:
                return
            packet, self.data = self.data[:size], self.data[size:]
            yield packet[1], packet[4:]

    def ask(self, method, url=None, extra="", body=""):
        self.number += 1
        if body:
            extra += "Content-Type: application/sdp\r\nContent-Length: %d\r\n" % len(body)
        self.sock.sendall(("%s %s RTSP/1.0\r\nCSeq: %d\r\n%s%s%s\r\n%s" % (
            method, url or self.url, self.number, self.head, self.session, extra, body)).encode())
        while b"\r\n\r\n" not in self.data:
            self.more()
        head, self.data = self.data.split(b"\r\n\r\n", 1)
        lines = head.decode("utf-8", "replace").split("\r\n")
        if lines[0].split()[1:2] != ["200"]:
            raise Broken(method + ": " + lines[0])
        fields = {name.strip().lower(): value.strip() for name, _, value in (line.partition(":") for line in lines[1:])}
        if "session" in fields:
            self.session = "Session: " + fields["session"].split(";")[0] + "\r\n"
        size = int(fields.get("content-length", 0))
        while len(self.data) < size:
            self.more()
        answer, self.data = self.data[:size], self.data[size:]
        return fields, answer.decode("utf-8", "replace")


def video_part(sdp):
    """The lines that describe the video, and the address that sets it up."""
    found = re.search(r"^m=video .*?(?=^m=|\Z)", sdp.replace("\r\n", "\n"), re.S | re.M)
    if not found:
        raise Broken("no video")
    lines = [line for line in found[0].split("\n") if line.startswith(("m=", "a=rtpmap", "a=fmtp"))]
    control = re.search(r"^a=control:(.+)$", found[0], re.M)
    return lines, control[1].strip() if control else ""


def open_camera(path, password):
    """Ask for a camera's video only. The packets follow on channel 0."""
    conn = Connection(path, mixer.USER, password)
    fields, sdp = conn.ask("DESCRIBE", extra="Accept: application/sdp\r\n")
    lines, control = video_part(sdp)
    if not control.startswith("rtsp://"):
        control = fields.get("content-base", conn.url + "/").rstrip("/") + "/" + control
    conn.ask("SETUP", control, "Transport: RTP/AVP/TCP;unicast;interleaved=0-1\r\n")
    conn.ask("PLAY", extra="Range: npt=0.000-\r\n")
    return conn, lines


def open_target(path, password, video, form):
    """Publish the video on channel 0 and the sound on channel 2."""
    conn = Connection(path, mixer.USER, password)
    sdp = "\r\n".join(["v=0", "o=- 0 0 IN IP4 127.0.0.1", "s=NestUnifi", "c=IN IP4 0.0.0.0", "t=0 0", *video,
                       "a=control:trackID=0", "m=audio 0 RTP/AVP %d" % form.kind, *form.lines, "a=control:trackID=1", ""])
    conn.ask("ANNOUNCE", body=sdp)
    for track in (0, 1):
        conn.ask("SETUP", "%s/trackID=%d" % (conn.url, track),
                 "Transport: RTP/AVP/TCP;unicast;interleaved=%d-%d;mode=record\r\n" % (2 * track, 2 * track + 1))
    conn.ask("RECORD", extra="Range: npt=0.000-\r\n")
    return conn


class Sound:
    """The camera's sound in pieces, from an ffmpeg that is started again whenever it stops."""
    def __init__(self, source, form):
        self.source, self.form, self.process, self.data, self.pieces, self.playing = source, form, None, b"", [], False
        self.again, self.pause, self.begun, self.heard = 0.0, 2, 0.0, None

    def keep_going(self, now):
        if self.process is None and now >= self.again:
            self.process = subprocess.Popen(
                ["ffmpeg", "-nostdin", "-loglevel", "quiet", "-fflags", "nobuffer", "-flags", "low_delay",
                 "-rtsp_transport", "tcp", "-timeout", "5000000", "-analyzeduration", "0", "-i", self.source, "-vn",
                 "-ar", str(self.form.rate), "-ac", "1", *self.form.options, "-flush_packets", "1", "pipe:1"],
                stdout=subprocess.PIPE)
            self.begun, self.data = now, b""

    def read(self, now):
        data = os.read(self.process.stdout.fileno(), 65536)
        if data:
            whole, self.data = self.form.split(self.data + data)
            self.pieces += whole
            self.tell(True)
            return
        self.process.stdout.close()
        self.process.wait()
        self.process = None
        # A camera without sound is asked for it ever less often, up to once a minute.
        self.pause = 2 if now - self.begun > 60 else min(2 * self.pause, 60)
        self.again = now + self.pause

    def tell(self, heard):
        if heard != self.heard:
            self.heard = heard
            print("NestUnifi: sound of %s: %s" % (self.source.rsplit("/", 1)[1], "on" if heard else "none, silence instead"),
                  file=sys.stderr, flush=True)

    def piece(self):
        """The next piece, or a silent one."""
        if len(self.pieces) > LATE:
            self.pieces = self.pieces[-READY:]
        if not self.playing and len(self.pieces) >= READY:
            self.playing = True
        if self.playing and self.pieces:
            return self.pieces.pop(0)
        self.playing = False
        if self.process is None:
            self.tell(False)
        return self.form.silence

    def stop(self):
        if self.process:
            self.process.kill()
            self.process.wait()


class Order:
    """Video packets in the order of their numbers. A camera sends a lost packet again, so it comes after later ones.
    Passed on like that, the picture's clock would run back."""
    def __init__(self):
        self.number, self.early = None, {}  # The number that comes next, and what is ahead of it with its arrival.

    def add(self, packet, now):
        """The packets that can go on now that this one is here."""
        number = int.from_bytes(packet[2:4], "big")
        ahead = 0 if self.number is None else (number - self.number) & 0xffff
        if FAR < ahead < 0x10000 - FAR:
            passed, self.number, self.early = self.sorted(), number, {}
            return passed + self.add(packet, now)
        if ahead <= FAR:  # Otherwise it is too late, or here for the second time.
            self.early.setdefault(number, (now, packet))
            if self.number is None:
                self.number = number
        return self.following()

    def sorted(self):
        return [self.early[n][1] for n in sorted(self.early, key=lambda n: (n - self.number) & 0xffff)]

    def following(self):
        passed = []
        while self.number in self.early:
            passed.append(self.early.pop(self.number)[1])
            self.number = (self.number + 1) & 0xffff
        return passed

    def until(self):
        """When the wait for a missing packet ends."""
        return min(now for now, _ in self.early.values()) + PATIENCE if self.early else None

    def overdue(self, now):
        """What can go on because the packet before it is not coming any more."""
        passed = []
        while self.early and self.until() <= now:
            self.number = min(self.early, key=lambda n: (n - self.number) & 0xffff)
            passed += self.following()
        return passed


def relay(camera, target, sound):
    """Pass the packets on until the camera or the media server ends the connection."""
    source, serial, count, began = secrets.randbits(32), secrets.randbits(16), 0, None
    form = sound.form
    length, order = form.samples / form.rate, Order()
    report, reported = b"$\1\0\x08" + struct.pack(">BBHI", 0x80, 201, 1, source), time.monotonic()
    while True:
        now = time.monotonic()
        sound.keep_going(now)
        if now - reported >= ALIVE:  # An empty receiver report, which asks for no answer.
            camera.sock.sendall(report)
            reported = now
        video = [packet for channel, one in camera.packets() if channel == 0 for packet in order.add(one, now)]
        for packet in video + order.overdue(now):
            target.sock.sendall(b"$\0" + len(packet).to_bytes(2, "big") + packet)
            began = began or now  # Picture and sound start together: the media server times each by its first packet.
        while began and began + count * length <= now:
            mark = 0x80 if form.marks or not count else 0
            piece = sound.piece()
            packet = struct.pack(">BBHII", 0x80, form.kind | mark, (serial + count) & 0xffff,
                                 count * form.samples & 0xffffffff, source) + form.head(piece) + piece
            target.sock.sendall(b"$\2" + len(packet).to_bytes(2, "big") + packet)
            count += 1
        ready = [camera.sock, target.sock] + ([sound.process.stdout] if sound.process else [])
        due = [at for at in (began and began + count * length, order.until()) if at]
        wait = max(0, min(due) - time.monotonic()) if due else 1
        for item in select.select(ready, [], [], wait)[0]:
            if item is camera.sock:
                camera.more()
            elif item is target.sock:
                target.more()  # Reports about what the media server received.
                target.data = b""
            else:
                sound.read(time.monotonic())


def run(target, camera, form):
    with open(mixer.MEDIA) as f:
        password = next(user["pass"] for user in json.load(f)["authInternalUsers"] if user.get("user") == mixer.USER)
    for number in (signal.SIGINT, signal.SIGTERM):
        signal.signal(number, lambda *_: sys.exit(0))
    sound = Sound(mixer.SOURCE % (mixer.USER, password) + camera + mixer.SOUND, form)
    try:
        video, lines = open_camera(camera, password)
        relay(video, open_target(target, password, lines, form), sound)
    except (OSError, Broken) as exc:
        print("NestUnifi: video of %s with sound ended: %s" % (camera, exc), file=sys.stderr, flush=True)
        return 1
    finally:
        sound.stop()


def test(name):
    with socket.socket(socket.AF_UNIX) as conn:
        conn.settimeout(200)
        conn.connect(CONTROL)
        conn.sendall(json.dumps({"action": "soundtest", "camera": name}).encode() + b"\n")
        conn.shutdown(socket.SHUT_WR)
        with conn.makefile("rb") as incoming:
            answer = json.loads(incoming.readline(256 * 1024))
    if not answer["ok"]:
        known = identify(answer["error"])
        words = json.loads((Path(__file__).resolve().parent / "locales/en.json").read_text(encoding="utf-8"))
        text = words.get("error." + known.get("code", ""), answer["error"])
        raise SystemExit(re.sub(r"\{(\w+)\}", lambda m: str(known.get("params", {}).get(m[1], m[0])), text))
    print('Added "%s". Adopt it in UniFi Protect with the username %s and the password of %s.\n'
          "To stop testing, remove it in Protect and then on the admin page." % (
              answer["result"]["name"], answer["result"]["username"], name))


if __name__ == "__main__":
    if len(sys.argv) == 4 and sys.argv[1] in ("run", "watch"):
        sys.exit(run(*sys.argv[2:], RECORDER if sys.argv[1] == "run" else BROWSER))
    if len(sys.argv) != 3 or sys.argv[1] != "test":
        raise SystemExit('Usage: docker exec nestunifi python3 -IB /app/sound.py test "<name of the camera>"')
    test(sys.argv[2])
