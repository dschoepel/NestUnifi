"""The diagnostics' counters: whose fault a disconnect is, restarts, load, and a log that reaches further back."""
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

import health
from suite import runtime


class Recorders(unittest.TestCase):
    def setUp(self):
        self.seen = health.Recorders()

    def leave(self, stream, at, back=None):
        self.seen.heard(stream, 0, at)
        if back:
            self.seen.heard(stream, 1, back)

    def test_a_recorder_that_lets_go_is_counted_with_how_long_it_was_away(self):
        self.seen.heard("cam-a", 1, 1000)
        self.assertEqual(self.seen.summary(1001)["cameras"]["cam-a"],
                         {"since": 1000, "drops": 0, "interrupted": 0, "last": None, "away": None, "repeated": False})
        self.leave("cam-a", 1100, 1105)
        self.assertEqual(self.seen.summary(1106)["cameras"]["cam-a"],
                         {"since": 1105, "drops": 1, "interrupted": 0, "last": 1100, "away": 5, "repeated": False})
        self.leave("cam-a", 1200)
        self.assertEqual(self.seen.summary(1202)["cameras"]["cam-a"]["drops"], 1)  # What caused it may still be told.
        self.assertEqual(self.seen.summary(1204)["cameras"]["cam-a"],
                         {"since": None, "drops": 2, "interrupted": 0, "last": 1200, "away": None, "repeated": False})
        self.assertEqual(self.seen.summary(1106 + 86400)["cameras"]["cam-a"]["drops"], 1)
        self.assertEqual(self.seen.summary(1300 + 86400)["cameras"], {})

    def test_a_short_look_and_a_stopped_camera_service_do_not_count(self):
        self.seen.heard("cam-a", 1, 1000)
        self.leave("cam-a", 1005)
        self.leave("cam-a", 1006)  # A second "0" without a connection before it.
        self.seen.heard("cam-a", 1, 1010)
        self.seen.forget("cam-a")
        self.leave("cam-a", 1100)
        self.assertEqual(self.seen.summary(1200), {"cameras": {}, "together": []})

    def test_a_disconnect_after_our_own_interruption_is_not_the_recorders(self):
        self.seen.sources = {"cam-mix-1": {"cam-a", "cam-b"}}
        for stream in ("cam-a", "cam-b", "cam-mix-1"):
            self.seen.heard(stream, 1, 1000)
        self.seen.interrupted("cam-a", 1100)
        for stream in ("cam-a", "cam-b", "cam-mix-1"):
            self.leave(stream, 1102, 1110)
        found = self.seen.summary(1120)
        self.assertEqual({k: (v["drops"], v["interrupted"]) for k, v in found["cameras"].items()},
                         {"cam-a": (0, 1), "cam-b": (1, 0), "cam-mix-1": (0, 1)})
        self.assertEqual(found["together"], [])
        # The cause is read just after the disconnect, and holds for every camera. Long before, it explains nothing.
        self.leave("cam-a", 1200, 1201)
        self.seen.interrupted(None, 1202)
        self.leave("cam-b", 1230)
        self.assertEqual({k: (v["drops"], v["interrupted"]) for k, v in self.seen.summary(1240)["cameras"].items()},
                         {"cam-a": (0, 2), "cam-b": (2, 0), "cam-mix-1": (0, 1)})

    def test_cameras_that_lose_their_recorder_at_once_are_one_event(self):
        for stream in ("cam-a", "cam-b", "cam-c"):
            self.seen.heard(stream, 1, 1000)
        self.leave("cam-a", 1100, 1104)
        self.leave("cam-b", 1100.4, 1105)
        self.leave("cam-c", 1130)
        self.leave("cam-b", 1300)
        self.leave("cam-a", 1304)
        self.assertEqual(self.seen.summary(1400)["together"], [{"at": 1100, "cameras": 2}, {"at": 1300, "cameras": 2}])

    def test_one_camera_that_keeps_losing_its_recorder_is_told_apart(self):
        for stream, times in (("cam-a", (1100, 1300, 1500)), ("cam-b", (1200, 1400))):
            self.seen.heard(stream, 1, 1000)
            for at in times:
                self.leave(stream, at, at + 30)
        self.assertEqual({stream: seen["repeated"] for stream, seen in self.seen.summary(1600)["cameras"].items()},
                         {"cam-a": True, "cam-b": False})

    def test_three_times_within_an_hour_is_repeated_for_the_hour_after(self):
        at = lambda *times: [{"at": time, "cameras": 2} for time in times]
        self.assertFalse(health.repeated(at(0, 1000), 1100))
        self.assertFalse(health.repeated(at(0, 2000, 4000), 4100))
        self.assertTrue(health.repeated(at(0, 1000, 3600), 3601))
        self.assertTrue(health.repeated(at(0, 1000, 3600, 9000), 7200))
        self.assertFalse(health.repeated(at(0, 1000, 3600), 7300))
        self.assertFalse(health.repeated([], 0))


class Starting(unittest.TestCase):
    def test_a_missing_connection_is_no_problem_right_after_a_start(self):
        self.assertEqual([health.starting(started, 1000) for started in (None, 1000, 1000 - health.STARTUP + 1, 1000 - health.STARTUP)],
                         [False, True, True, False])


class Supervisor(unittest.TestCase):
    CAM = {"mac": "02:00:00:00:00:01", "name": "Tuin", "uuid": "a", "ports": {"soap": 18081},
           "streams": [{"rtsp": "rtsp://mediamtx:8554/cam-tuin"}]}

    def setUp(self):
        for name, value in (("recorders", health.Recorders()), ("services", health.Services()),
                            ("atomic", lambda *args: None), ("stop", lambda proc: None)):
            patcher = patch.object(runtime, name, value)
            patcher.start()
            self.addCleanup(patcher.stop)

    def test_only_the_running_camera_service_reports_connections(self):
        camera = runtime.Endpoint(self.CAM, "", "eth0")
        heard, camera.server = camera.listener(), object()
        with patch.object(runtime.time, "time", return_value=1000):
            heard("2026/12/24 10:00:00 recorder connections: 1\n")
            heard("2026/12/24 10:00:00 INF something else: 0\n")
        self.assertEqual(runtime.recorders.since, {"cam-tuin": 1000})
        camera.configure(self.CAM, "")  # NestUnifi restarts it, which ends the connection.
        with patch.object(runtime.time, "time", return_value=1100):
            heard("2026/12/24 10:01:40 recorder connections: 0\n")
        self.assertEqual(runtime.recorders.summary(1200), {"cameras": {}, "together": []})

    def test_video_that_stops_explains_the_disconnect(self):
        self.addCleanup(runtime.sessions.clear)
        for state in ("live", "renewing", "live"):
            runtime.session("session state changed camera=Tuin state=%s\n" % state)
        self.assertFalse(runtime.recorders.causes)
        runtime.session("session state changed camera=Tuin state=backoff\n")
        self.assertEqual([stream for stream, _ in runtime.recorders.causes], ["cam-tuin"])

    def test_only_a_service_that_stopped_by_itself_counts_as_restarted(self):
        known = health.Services()
        known.started("media", 10.5, False)
        known.started("media", 20, True)
        known.started("bridge", 30, False)
        known.started("bridge", 40, False)
        self.assertEqual(known.summary(), {"media": {"since": 20, "restarts": 1}, "bridge": {"since": 40, "restarts": 0}})
        known.gone("bridge")
        self.assertEqual(set(known.summary()), {"media"})


class Rest(unittest.TestCase):
    def test_load_is_an_average_and_absent_where_the_kernel_does_not_count(self):
        with tempfile.TemporaryDirectory() as tmp, patch.object(health, "CGROUP", Path(tmp)):
            load = health.Load()
            load.sample(0)
            self.assertEqual((load.now(10)["cpu_percent_of_one_core"], load.now(10)["memory_mb"]), (None, None))
            Path(tmp, "cpu.stat").write_text("usage_usec 1000000\nuser_usec 5\n")
            Path(tmp, "memory.current").write_text(str(300 * 2**20))
            Path(tmp, "memory.stat").write_text("anon 1\ninactive_file %d\n" % (100 * 2**20))
            load.sample(100)
            Path(tmp, "cpu.stat").write_text("usage_usec 13000000\nuser_usec 5\n")
            load.sample(130)  # Too soon after the first to keep.
            found = load.now(160)
            self.assertEqual((found["cpu_percent_of_one_core"], found["seconds"], found["memory_mb"]), (20.0, 60, 200))

    def test_a_run_of_lost_packet_warnings_becomes_one_line(self):
        lost = "2026-12-24 10:00:%02d 2026/12/24 10:00:%02d WAR [RTSP] [session 1a2b3c4d] %d RTP packet%s lost"
        lines = ["first", lost % (1, 1, 3, "s"), lost % (2, 2, 1, ""), "middle", lost % (9, 9, 4, "s")]
        self.assertEqual(health.joined(lines), [
            "first", "2026-12-24 10:00:01 NestUnifi: 2 warnings of lost RTP packets up to 10:00:02, 4 packets together",
            "middle", lines[4]])
        self.assertEqual(health.joined([]), [])


if __name__ == "__main__":
    unittest.main()
