"""What the diagnostics add up: how often recorders let go of a camera, which services had to start again, and what the
container uses. All of it is kept in memory and starts over with the container."""
import os
import re
import threading
from collections import deque
from pathlib import Path

DAY = 86400
STAYED = 10  # A recorder that was connected for fewer seconds than this only had a look.
SETTLE = 3   # Services report through separate pipes, so what caused a disconnect may be read just after it.
CAUSE = 10   # Seconds in which an interruption of our own explains a disconnect that follows it.
OFTEN, HOUR = 3, 3600  # Losing the recorder together this many times within an hour is worth a message.
STARTUP = 180  # Seconds after a start in which a missing connection is no problem yet.
TOGETHER = 5  # Cameras that lose their recorder within this many seconds of the first lose it as one event.
CGROUP = Path("/sys/fs/cgroup")


class Recorders:
    """Follows the recorder connections of every camera, by stream path.

    A disconnect counts as the recorder's own ("drops") unless the video behind it was interrupted, because then the
    recorder had nothing left to read ("interrupted"). The supervisor tells both from separate threads."""

    def __init__(self):
        self.lock = threading.Lock()
        self.sources = {}  # The streams a combined picture is made of. Every other camera depends on its own.
        self.since = {}
        self.pending, self.causes = [], deque(maxlen=1000)
        self.left = deque(maxlen=5000)

    def heard(self, stream, count, now):
        with self.lock:
            if count and stream not in self.since:
                self.since[stream] = now
                for event in list(self.left) + self.pending:
                    if event["stream"] == stream and event["away"] is None:
                        event["away"] = round(now - event["at"])
            elif not count and now - self.since.pop(stream, now) >= STAYED:
                self.pending.append({"stream": stream, "at": now, "away": None})

    def forget(self, stream):
        """The camera service was stopped, so its connections ended without the recorder doing anything."""
        with self.lock:
            self.since.pop(stream, None)

    def interrupted(self, stream, now):
        """The video of one camera stopped, or that of every camera when no stream is named."""
        with self.lock:
            self.causes.append((stream, now))

    def explained(self, event):
        mine = self.sources.get(event["stream"], ()) or {event["stream"]}
        return any((stream is None or stream in mine) and -SETTLE <= event["at"] - at <= CAUSE for stream, at in self.causes)

    def summary(self, now):
        with self.lock:
            for event in [e for e in self.pending if now - e["at"] > SETTLE]:
                self.pending.remove(event)
                self.left.append(dict(event, own=self.explained(event)))
            while self.left and now - self.left[0]["at"] > DAY:
                self.left.popleft()
            cameras, together, first = {}, [], None
            for stream in set(self.since) | {e["stream"] for e in self.left}:
                mine = [e for e in self.left if e["stream"] == stream]
                drops = [e for e in mine if not e["own"]]
                since = self.since.get(stream)
                cameras[stream] = {"since": since and int(since), "drops": len(drops), "interrupted": len(mine) - len(drops),
                                   "last": int(drops[-1]["at"]) if drops else None, "away": drops[-1]["away"] if drops else None,
                                   "repeated": repeated(drops, now)}
            for event in sorted((e for e in self.left if not e["own"]), key=lambda e: e["at"]):
                if first is None or event["at"] - first > TOGETHER:
                    first = event["at"]
                    together.append((first, set()))
                together[-1][1].add(event["stream"])
            return {"cameras": cameras,
                    "together": [{"at": int(at), "cameras": len(streams)} for at, streams in together if len(streams) > 1]}


def starting(started, now):
    """Whether NestUnifi started so recently that cameras and Protect may still be connecting."""
    return started is not None and now - started < STARTUP


def repeated(events, now):
    """Whether something, such as Protect dropping several cameras at once, kept happening, up to an hour after it last
    was so. That hour lets a message wait until the problem has lasted, as with every other problem."""
    times = [event["at"] for event in events]
    return any(last - first <= HOUR and now - last <= HOUR for first, last in zip(times, times[OFTEN - 1:]))


class Services:
    """Since when each service runs, and how often it had to start again because it stopped by itself."""

    def __init__(self):
        self.known = {}

    def started(self, name, now, crashed):
        entry = self.known.setdefault(name, {"since": None, "restarts": 0})
        entry["since"] = int(now)
        entry["restarts"] += bool(crashed)

    def gone(self, name):
        self.known.pop(name, None)

    def summary(self):
        return {name: dict(entry) for name, entry in self.known.items()}


class Load:
    """Processor and memory use of the container, as the kernel counts them (cgroup v2). None where it does not."""

    def __init__(self):
        self.samples = deque(maxlen=6)

    def used(self):
        try:
            return int(re.search(r"^usage_usec (\d+)", (CGROUP / "cpu.stat").read_text(), re.M)[1]) / 1e6
        except (OSError, TypeError):
            return None

    def sample(self, now):
        """Called every few seconds. One sample a minute is kept, so the average covers the last five or six."""
        if not self.samples or now - self.samples[-1][0] >= 60:
            used = self.used()
            if used is not None:
                self.samples.append((now, used))

    def now(self, now):
        used, first = self.used(), next(iter(list(self.samples)), None)
        percent = round(100 * (used - first[1]) / (now - first[0]), 1) if used is not None and first and now - first[0] >= 1 else None
        try:  # Like docker stats: without the files the kernel only keeps in memory while there is room.
            cache = re.search(r"^inactive_file (\d+)", (CGROUP / "memory.stat").read_text(), re.M)
            memory = round((int((CGROUP / "memory.current").read_text()) - int(cache[1] if cache else 0)) / 2**20)
        except (OSError, ValueError):
            memory = None
        return {"cpu_percent_of_one_core": percent, "seconds": round(now - first[0]) if percent is not None else None,
                "cores": os.cpu_count(), "memory_mb": memory}


LOST = re.compile(r"\[RTSP\] \[session \w+\] (\d+) RTP packets? lost")


def joined(lines):
    """The log with every run of warnings about lost packets in one line. A weak connection gives thousands of them."""
    result, run = [], []
    for line in list(lines) + [None]:
        found = LOST.search(line) if line is not None else None
        if found:
            run.append((line, int(found[1])))
            continue
        if len(run) > 1:
            result.append("%s NestUnifi: %d warnings of lost RTP packets up to %s, %d packets together" % (
                run[0][0][:19], len(run), run[-1][0][11:19], sum(count for _, count in run)))
        else:
            result += [one for one, _ in run]
        run = []
        if line is not None:
            result.append(line)
    return result
