"""Put a sound track that a recorder accepts beside a camera's video.

The media server runs this while someone reads such a path:
    sound.py run <path to publish> <path of the camera>
Someone on this system makes a test camera with sound, beside the camera itself, with:
    docker exec nestunifi python3 -IB /app/sound.py test "<name of the camera>"

The video packets pass through as they are. The sound becomes G.711, and there is always sound: silence takes its
place while the camera gives none. So ffmpeg, which only decodes the sound, can stop, hang or start over without the
video or the recorder noticing.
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
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))  # python -I leaves the script directory out
import mixer
from errors import identify

SERVER = ("127.0.0.1", 8554)
CONTROL = "/run/control/control.sock"
PIECE = 160  # Bytes in a packet of G.711: 20 ms at 8000 samples a second.
LENGTH = PIECE / 8000
SILENCE = b"\xd5" * PIECE  # Zero in A-law.
READY = 5 * PIECE  # Sound waits until there is this much, so a late packet leaves no hole.
LATE = 15 * PIECE  # More than this and the sound would run behind the picture.
ALIVE = 10  # Seconds between signs of life: the media server drops a viewer it has not heard from for a minute.


class Broken(Exception):
    pass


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


def open_target(path, password, video):
    """Publish the video on channel 0 and the sound on channel 2."""
    conn = Connection(path, mixer.USER, password)
    sdp = "\r\n".join(["v=0", "o=- 0 0 IN IP4 127.0.0.1", "s=NestUnifi", "c=IN IP4 0.0.0.0", "t=0 0", *video,
                       "a=control:trackID=0", "m=audio 0 RTP/AVP 8", "a=rtpmap:8 PCMA/8000", "a=control:trackID=1", ""])
    conn.ask("ANNOUNCE", body=sdp)
    for track in (0, 1):
        conn.ask("SETUP", "%s/trackID=%d" % (conn.url, track),
                 "Transport: RTP/AVP/TCP;unicast;interleaved=%d-%d;mode=record\r\n" % (2 * track, 2 * track + 1))
    conn.ask("RECORD", extra="Range: npt=0.000-\r\n")
    return conn


class Sound:
    """The camera's sound as G.711, from an ffmpeg that is started again whenever it stops."""
    def __init__(self, source):
        self.source, self.process, self.data, self.playing = source, None, b"", False
        self.again, self.pause, self.begun, self.heard = 0.0, 2, 0.0, None

    def keep_going(self, now):
        if self.process is None and now >= self.again:
            self.process = subprocess.Popen(
                ["ffmpeg", "-nostdin", "-loglevel", "quiet", "-fflags", "nobuffer", "-flags", "low_delay",
                 "-rtsp_transport", "tcp", "-timeout", "5000000", "-analyzeduration", "0", "-i", self.source, "-vn",
                 "-c:a", "pcm_alaw", "-ar", "8000", "-ac", "1", "-f", "alaw", "-flush_packets", "1", "pipe:1"],
                stdout=subprocess.PIPE)
            self.begun = now

    def read(self, now):
        data = os.read(self.process.stdout.fileno(), 65536)
        if data:
            self.data += data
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
        """The next 20 ms."""
        if len(self.data) > LATE:
            self.data = self.data[-READY:]
        if not self.playing and len(self.data) >= READY:
            self.playing = True
        if self.playing and len(self.data) >= PIECE:
            piece, self.data = self.data[:PIECE], self.data[PIECE:]
            return piece
        self.playing = False
        if self.process is None:
            self.tell(False)
        return SILENCE

    def stop(self):
        if self.process:
            self.process.kill()
            self.process.wait()


def relay(camera, target, sound):
    """Pass the packets on until the camera or the media server ends the connection."""
    source, serial, count, began = secrets.randbits(32), secrets.randbits(16), 0, None
    report, reported = b"$\1\0\x08" + struct.pack(">BBHI", 0x80, 201, 1, source), time.monotonic()
    while True:
        now = time.monotonic()
        sound.keep_going(now)
        if now - reported >= ALIVE:  # An empty receiver report, which asks for no answer.
            camera.sock.sendall(report)
            reported = now
        for _, packet in ((c, p) for c, p in camera.packets() if c == 0):
            target.sock.sendall(b"$\0" + len(packet).to_bytes(2, "big") + packet)
            began = began or now  # Picture and sound start together: the media server times each by its first packet.
        while began and began + count * LENGTH <= now:
            header = struct.pack(">BBHII", 0x80, 8 if count else 0x88, (serial + count) & 0xffff, count * PIECE & 0xffffffff, source)
            packet = header + sound.piece()
            target.sock.sendall(b"$\2" + len(packet).to_bytes(2, "big") + packet)
            count += 1
        ready = [camera.sock, target.sock] + ([sound.process.stdout] if sound.process else [])
        wait = max(0, began + count * LENGTH - time.monotonic()) if began else 1
        for item in select.select(ready, [], [], wait)[0]:
            if item is camera.sock:
                camera.more()
            elif item is target.sock:
                target.more()  # Reports about what the media server received.
                target.data = b""
            else:
                sound.read(time.monotonic())


def run(target, camera):
    with open(mixer.MEDIA) as f:
        password = next(user["pass"] for user in json.load(f)["authInternalUsers"] if user.get("user") == mixer.USER)
    for number in (signal.SIGINT, signal.SIGTERM):
        signal.signal(number, lambda *_: sys.exit(0))
    sound = Sound(mixer.SOURCE % (mixer.USER, password) + camera + mixer.SOUND)
    try:
        video, lines = open_camera(camera, password)
        relay(video, open_target(target, password, lines), sound)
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
    if len(sys.argv) == 4 and sys.argv[1] == "run":
        sys.exit(run(*sys.argv[2:]))
    if len(sys.argv) != 3 or sys.argv[1] != "test":
        raise SystemExit('Usage: docker exec nestunifi python3 -IB /app/sound.py test "<name of the camera>"')
    test(sys.argv[2])
