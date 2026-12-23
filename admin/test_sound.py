"""The sound track beside a camera's video: silence without sound, and video that never waits for it."""
import os
import socket
import threading
import time
import unittest
from unittest.mock import patch

import sound

SDP = ("v=0\r\nm=audio 0 RTP/AVP 111\r\na=rtpmap:111 opus/48000/2\r\na=control:trackID=0\r\n"
       "m=video 0 RTP/AVP 96\r\na=rtpmap:96 H264/90000\r\na=fmtp:96 packetization-mode=1\r\n"
       "a=control:rtsp://127.0.0.1:8554/cam-a/trackID=1\r\n")


class Deaf:
    """A camera that never gives sound."""
    process = None

    def __init__(self, form):
        self.form = form

    def keep_going(self, now):
        pass

    def piece(self):
        return self.form.silence


def packets(conn):
    """Everything the media server gets until the relay stops, as (channel, packet)."""
    found, data = [], b""
    while True:
        try:
            more = conn.recv(65536)
        except OSError:
            more = b""
        if not more:
            return found
        data += more
        while len(data) >= 4 and len(data) >= 4 + int.from_bytes(data[2:4], "big"):
            size = 4 + int.from_bytes(data[2:4], "big")
            found.append((data[1], data[4:size]))
            data = data[size:]


def video(number, size=1000):
    return b"\x80\x60" + (number & 0xffff).to_bytes(2, "big") + bytes([number & 0xff]) * (size - 4)


class Relay(unittest.TestCase):
    def test_video_is_found_in_the_description_whatever_its_place(self):
        lines, control = sound.video_part(SDP)
        self.assertEqual(lines, ["m=video 0 RTP/AVP 96", "a=rtpmap:96 H264/90000", "a=fmtp:96 packetization-mode=1"])
        self.assertEqual(control, "rtsp://127.0.0.1:8554/cam-a/trackID=1")
        with self.assertRaises(sound.Broken):
            sound.video_part("v=0\r\nm=audio 0 RTP/AVP 111\r\n")

    def test_video_passes_unchanged_beside_a_steady_sound_track(self):
        for form in (sound.RECORDER, sound.BROWSER):
            with self.subTest(form.kind):
                self.steady(form)

    def steady(self, form):
        ends = [socket.socketpair() for _ in range(2)]
        for pair in ends:
            for end in pair:
                self.addCleanup(end.close)
        conns = []
        for ours, _ in ends:
            conn = sound.Connection.__new__(sound.Connection)
            conn.sock, conn.data = ours, b""
            conns.append(conn)
        got, said = [], []
        reader = threading.Thread(target=lambda: got.extend(packets(ends[1][1])))
        reader.start()

        def play():
            for n in range(10):
                frame = b"$\0" + (1000).to_bytes(2, "big") + video(n)
                ends[0][1].sendall(frame[:500])  # A packet can arrive in two parts.
                time.sleep(0.02)
                ends[0][1].sendall(frame[500:] + b"$\1\0\4RTCP")
            time.sleep(0.1)
            said.append(ends[0][1].recv(4096))
            ends[0][1].close()
        ends[0][1].settimeout(5)
        threading.Thread(target=play).start()
        with patch.object(sound, "ALIVE", 0.05), self.assertRaises(sound.Broken):
            sound.relay(*conns, Deaf(form))
        ends[1][0].close()
        reader.join(5)
        self.assertEqual([p for c, p in got if c == 0], [video(n) for n in range(10)])
        heard = [p for c, p in got if c == 2]
        self.assertTrue(8 <= len(heard) <= 25, len(heard))  # About 50 a second.
        first = heard[0]
        self.assertEqual(first[:2], bytes([0x80, 0x80 | form.kind]))
        for n, packet in enumerate(heard):
            self.assertEqual(packet[12:], form.head(form.silence) + form.silence)
            self.assertEqual(int.from_bytes(packet[4:8], "big"), n * form.samples)
            self.assertEqual(int.from_bytes(packet[2:4], "big"), (int.from_bytes(first[2:4], "big") + n) & 0xffff)
        self.assertEqual({c for c, _ in got}, {0, 2})
        # The camera side hears from the relay now and then: without that the media server hangs up after a minute.
        reports = [said[0][n:n + 12] for n in range(0, len(said[0]), 12)]
        self.assertGreaterEqual(len(reports), 2)
        for report in reports:
            self.assertEqual(report[:8], b"$\1\0\x08\x80\xc9\0\1")


class Order(unittest.TestCase):
    def setUp(self):
        self.order = sound.Order()

    def give(self, *numbers, at=0.0):
        return [int.from_bytes(p[2:4], "big") for n in numbers for p in self.order.add(video(n), at)]

    def test_packets_in_order_pass_at_once_also_where_the_numbers_start_over(self):
        self.assertEqual(self.give(65534), [65534])
        self.assertEqual(self.give(65535, 65536, 65537), [65535, 0, 1])
        self.assertIsNone(self.order.until())

    def test_a_packet_sent_again_gets_its_place_back(self):
        self.assertEqual(self.give(65533, 65535, 65537), [65533])
        self.assertEqual(self.give(65534, at=0.1), [65534, 65535])
        self.assertEqual(self.give(65536, at=0.2), [0, 1])
        self.assertIsNone(self.order.until())

    def test_a_lost_packet_holds_the_picture_up_only_shortly(self):
        self.assertEqual(self.give(1, 3, 4), [1])
        self.give(6, at=0.3)
        self.assertEqual(self.order.until(), sound.PATIENCE)
        self.assertEqual(self.order.overdue(sound.PATIENCE - 0.01), [])
        self.assertEqual(self.order.overdue(sound.PATIENCE), [video(3), video(4)])
        self.assertEqual(self.give(2, 3, 4), [])  # Too late, or for the second time.
        self.assertEqual(self.order.overdue(0.3 + sound.PATIENCE), [video(6)])
        self.assertEqual(self.give(7), [7])

    def test_a_new_start_of_the_numbers_goes_on_at_once(self):
        self.assertEqual(self.give(5000, 5002), [5000])
        self.assertEqual(self.give(100, 101), [5002, 100, 101])
        self.assertEqual(self.give(40000, 40001), [40000, 40001])


class Pieces(unittest.TestCase):
    def setUp(self):
        self.sound = sound.Sound("rtsp://u:secret@127.0.0.1:8554/cam-a-audio", sound.RECORDER)

    def test_sound_waits_for_a_reserve_and_catches_up_when_late(self):
        s = self.sound
        s.process, silence = object(), sound.RECORDER.silence
        s.pieces = [b"a"] * (sound.READY - 1)
        self.assertEqual(s.piece(), silence)
        s.pieces.append(b"a")
        self.assertEqual([s.piece() for _ in range(5)], [b"a"] * 5)
        self.assertEqual(s.piece(), silence)
        s.pieces = [b"b"]
        self.assertEqual(s.piece(), silence)  # It ran dry, so it builds a reserve again.
        s.pieces = [b"o"] * 60 + [b"n"] * sound.READY
        self.assertEqual(s.piece(), b"n")

    def test_what_ffmpeg_gives_is_cut_into_whole_pieces(self):
        whole, rest = sound.RECORDER.split(b"a" * 160 + b"b" * 160 + b"c")
        self.assertEqual((whole, rest), ([b"a" * 160, b"b" * 160], b"c"))
        frame = bytes.fromhex("fff14c40017ffc01182007")  # Silence, as ffmpeg writes it to a file.
        whole, rest = sound.BROWSER.split(frame * 2 + frame[:9])
        self.assertEqual((whole, rest), ([sound.BROWSER.silence] * 2, frame[:9]))
        self.assertEqual(sound.BROWSER.head(whole[0]), b"\0\x10\0\x20")  # One frame of four bytes.
        with self.assertRaises(sound.Broken):
            sound.BROWSER.split(b"no sound at all")

    def test_a_camera_without_sound_is_asked_ever_less_often(self):
        class Ended:
            def __init__(self):
                self.stdout = open(os.devnull, "rb")

            def wait(self):
                pass
        waits, now = [], 0.0
        with patch.object(sound.subprocess, "Popen", lambda *a, **k: Ended()), patch("builtins.print") as said:
            for _ in range(7):
                self.sound.keep_going(now)
                self.assertIsNotNone(self.sound.process)
                self.sound.read(now)
                self.sound.keep_going(now)
                self.assertIsNone(self.sound.process)
                self.sound.piece()
                waits.append(self.sound.pause)
                now = self.sound.again
        self.assertEqual(waits, [4, 8, 16, 32, 60, 60, 60])
        said.assert_called_once()  # Not again at every attempt.
        self.assertNotIn("secret", str(said.call_args))


if __name__ == "__main__":
    unittest.main()
