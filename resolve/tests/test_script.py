"""Tests for the Resolve script, against a fake Resolve. Run: python3 -m unittest discover resolve/tests"""

import importlib.util
import os
import re
import unittest

os.environ["CC_RESOLVE_TEST"] = "1"
HERE = os.path.dirname(os.path.abspath(__file__))
spec = importlib.util.spec_from_file_location("cc_resolve", os.path.join(HERE, "..", "Creative Companion.py"))
cc = importlib.util.module_from_spec(spec)
spec.loader.exec_module(cc)


class Media:
    def __init__(self, media_id, keywords=""):
        self.media_id, self.keywords = media_id, keywords

    def GetMediaId(self):
        return self.media_id

    def GetClipProperty(self, key):
        return self.keywords if key == "Keywords" else ""


class Item:
    def __init__(self, name, start, end, media, color="", flags=(), markers=None):
        self.name, self.start, self.end, self.media = name, start, end, media
        self.color, self.flags, self.markers = color, list(flags), markers or {}

    def GetName(self):
        return self.name

    def GetStart(self):
        return self.start

    def GetEnd(self):
        return self.end

    def GetClipColor(self):
        return self.color

    def GetFlagList(self):
        return self.flags

    def GetMarkers(self):
        return self.markers

    def GetMediaPoolItem(self):
        return self.media


class Timeline:
    def __init__(self, tracks, markers=None):
        self.tracks, self.markers, self.playhead, self.moves = tracks, markers or {}, "01:00:05:00", []

    def GetName(self):
        return "Ana & Theo highlight"

    def GetSetting(self, key):
        return "24" if key == "timelineFrameRate" else ""

    def GetStartFrame(self):
        return 86400

    def GetStartTimecode(self):
        return "01:00:00:00"

    def GetMarkers(self):
        return self.markers

    def GetTrackCount(self, kind):
        return len(self.tracks) if kind == "video" else 0

    def GetItemListInTrack(self, kind, index):
        return self.tracks[index - 1]

    def GetCurrentTimecode(self):
        return self.playhead

    def SetCurrentTimecode(self, tc):
        self.playhead = tc
        self.moves.append(tc)
        return True


class Project:
    def __init__(self, export=True):
        if export:
            self.exported = []
            self.ExportCurrentFrameAsStill = self._export

    def _export(self, path):
        with open(path, "wb") as handle:
            handle.write(b"PNG")
        self.exported.append(path)
        return True

    def GetSetting(self, key):
        return ""


def timeline():
    vows = Item("A001_vows.mov", 86400, 86400 + 240, Media("m-1", "vows, ceremony"), color="Orange", flags=["Blue"])
    dance = Item("A002_dance.mov", 86400 + 240, 86400 + 720, Media("m-2"), color="Pink",
                 markers={24.0: {"name": "Marker 1", "note": "First dance, Theo dips Ana"}})
    broll = Item("B001_flowers.mov", 86400 + 60, 86400 + 120, Media("m-3"))
    return Timeline([[vows, dance], [broll]], markers={120.0: {"name": "Vows", "note": "Theo laughs mid-vow", "color": "Green"}})


class TimelineTests(unittest.TestCase):
    def test_collects_clips_in_order_with_their_markers(self):
        info = cc.collect_timeline(Project(), timeline())
        self.assertEqual(info["name"], "Ana & Theo highlight")
        self.assertEqual([c["name"] for c in info["clips"]], ["A001_vows.mov", "B001_flowers.mov", "A002_dance.mov"])
        vows = info["clips"][0]
        self.assertEqual(vows["seconds"], 10.0)
        self.assertEqual(vows["keywords"], ["vows", "ceremony"])
        self.assertEqual(vows["markers"], [{"frame": 86520, "name": "Vows", "note": "Theo laughs mid-vow"}])
        self.assertEqual(info["clips"][2]["markers"][0]["frame"], 86400 + 240 + 24)
        for clip in info["clips"]:
            self.assertRegex(clip["id"], r"^rv-[A-Za-z0-9-]{1,61}$")

    def test_session_photos_keep_notes_and_drop_default_marker_names(self):
        photos = cc.session_photos(cc.collect_timeline(Project(), timeline()))
        vows, flowers, dance = photos
        self.assertEqual(vows["pick"], "pick")
        self.assertEqual(vows["label"], "orange")
        self.assertEqual(vows["caption"], "Theo laughs mid-vow")
        self.assertEqual(vows["title"], "Vows")
        self.assertIsNone(flowers["pick"])
        self.assertEqual(dance["title"], "")
        self.assertEqual(dance["caption"], "First dance, Theo dips Ana")

    def test_stills_come_from_markers_first_one_per_clip_in_order(self):
        info = cc.collect_timeline(Project(), timeline())
        chosen = cc.choose_stills(info)
        self.assertEqual([frame for _, frame in chosen], [86520, 86400 + 90, 86400 + 264])
        self.assertEqual(len(cc.choose_stills(info, limit=1)), 1)

    def test_timecodes(self):
        self.assertEqual(cc.frames_to_timecode(86400 + 30, 24), "01:00:01:06")
        self.assertEqual(cc.frames_to_timecode(86400, 23.976), "01:00:00:00")
        self.assertEqual(cc.timecode_to_frames("01:00:01:06", 24), 86430)
        self.assertEqual(cc.timecode_to_frames("01:00:01;06", 30), 108036)

    def test_multipart_is_well_formed(self):
        body = cc.encode_multipart([("lrId", "rv-1"), ("photo", ("a.jpg", b"\xff\xd8", "image/jpeg"))], "B")
        self.assertIn(b'name="lrId"\r\n\r\nrv-1\r\n', body)
        self.assertIn(b'filename="a.jpg"\r\nContent-Type: image/jpeg\r\n\r\n\xff\xd8\r\n', body)
        self.assertTrue(body.endswith(b"--B--\r\n"))


class SendTests(unittest.TestCase):
    def setUp(self):
        self.calls = []
        self.real_call, self.real_shrink = cc.call, cc.shrink

        def fake_call(method, path, body=None, multipart=None):
            self.calls.append((method, path, body, multipart))
            if body and body.get("action") == "start":
                return {"session": {"id": "s-1"}}
            return {}

        def fake_shrink(path, edge, out):
            with open(out, "wb") as handle:
                handle.write(b"JPG")
            return out

        cc.call = fake_call
        cc.shrink = fake_shrink

    def tearDown(self):
        cc.call, cc.shrink = self.real_call, self.real_shrink

    def test_sends_clips_then_stills_then_stops_and_puts_the_playhead_back(self):
        line, project = timeline(), Project()
        clips, stills = cc.send_timeline(project, line, "p-1")
        self.assertEqual((clips, stills), (3, 3))
        actions = [c[2].get("action") for c in self.calls if c[2]]
        self.assertEqual(actions, ["start", "update", "stop"])
        start = self.calls[0][2]
        self.assertEqual((start["source"], start["timeline"]), ("resolve", "Ana & Theo highlight"))
        self.assertEqual(self.calls[1][2]["seen"], 3)
        uploads = [c for c in self.calls if c[3]]
        self.assertEqual(len(uploads), 3)
        self.assertEqual(dict((k, v) for k, v in uploads[0][3] if k == "lrId")["lrId"], self.calls[1][2]["photos"][0]["lrId"])
        self.assertEqual(line.moves[0], "01:00:05:00")
        self.assertEqual(line.playhead, "01:00:05:00")

    def test_stops_uploading_when_the_wedding_is_full_and_still_ends_the_session(self):
        def full(method, path, body=None, multipart=None):
            self.calls.append((method, path, body, multipart))
            if multipart:
                raise cc.ApiError("A project can hold up to 12 photos.", 400)
            return {"session": {"id": "s-1"}} if body and body.get("action") == "start" else {}

        cc.call = full
        clips, stills = cc.send_timeline(Project(), timeline(), "p-1")
        self.assertEqual(stills, 0)
        self.assertEqual(self.calls[-1][2]["action"], "stop")

    def test_without_still_export_the_clips_are_still_sent(self):
        messages = []
        clips, stills = cc.send_timeline(Project(export=False), timeline(), "p-1", messages.append)
        self.assertEqual((clips, stills), (3, 0))
        self.assertTrue(any("cannot export stills" in m for m in messages))



class LoginTests(unittest.TestCase):
    def test_a_login_is_only_sent_back_to_the_address_that_issued_it(self):
        here = "https://creative-companion.app"
        self.assertTrue(cc.login_matches_site({"site": here}, here))
        self.assertTrue(cc.login_matches_site({"site": here + "/"}, here))
        # Saved before logins carried an address: it belongs to the default site only.
        self.assertTrue(cc.login_matches_site({}, cc.DEFAULT_SITE))
        self.assertFalse(cc.login_matches_site({}, "https://elsewhere.example"))
        self.assertFalse(cc.login_matches_site({"site": here}, "http://localhost:3000"))

    def test_a_connect_code_signs_in_without_an_email_and_digits_still_use_the_email(self):
        sent = []
        saved = []
        original_send, original_save = cc._send, cc.save_login
        cc._send = lambda method, path, body=None, *a, **k: sent.append((path, body)) or {"login": {"accessToken": "t"}}
        cc.save_login = saved.append
        try:
            cc.sign_in("", " kmtr-qwhx ")
            cc.sign_in("me@studio.com", "123 456")
        finally:
            cc._send, cc.save_login = original_send, original_save
        self.assertEqual(sent[0], ("/api/plugin/redeem", {"code": "kmtr-qwhx", "app": "resolve"}))
        self.assertEqual(sent[1], ("/api/plugin/verify", {"email": "me@studio.com", "code": "123456"}))
        self.assertEqual(len(saved), 2)
        self.assertFalse(cc.is_connect_code("12345678"))

if __name__ == "__main__":
    unittest.main()
