"""
Creative Companion for DaVinci Resolve Studio.

Run it from Workspace > Scripts > Creative Companion. It signs in with a
connect code from the app (Settings > Export from > Connect), or with the
same emailed code as the website, and "Send this timeline" sends a shoot:

- the clips on the timeline, in order, with their marker notes and names,
  flags, colours and keywords;
- still frames at your markers (or from the middle of the longest clips),
  up to 12, exported by Resolve and made small with macOS's sips. They are
  rendered frames, so they carry no location data. Never the video itself.

Sending again updates the same shoot; stills already sent are not added
twice. Nothing is sent until you press Send. The login is kept in the macOS
keychain. See https://creative-companion.app/privacy

Needs Resolve Studio (scripting is not available in the free version) and
Python 3, as Resolve's own scripting does.
"""

import json
import os
import re
import shutil
import subprocess
import tempfile
import time
import urllib.error
import urllib.request
import uuid

DEFAULT_SITE = "https://creative-companion.app"
KEYCHAIN_SERVICE = "creative-companion-resolve"
SETTINGS_FILE = os.path.join(os.path.expanduser("~"), ".creative-companion-resolve.json")
MAX_STILLS = 12
PHOTO_EDGE = 1568
THUMB_EDGE = 640
LABELS = {
    "red", "yellow", "green", "blue", "purple", "orange", "apricot", "lime", "olive",
    "teal", "navy", "violet", "pink", "tan", "beige", "brown", "chocolate",
}


# ---------------------------------------------------------------- settings


def load_settings():
    try:
        with open(SETTINGS_FILE) as handle:
            value = json.load(handle)
            return value if isinstance(value, dict) else {}
    except (OSError, ValueError):
        return {}


def save_settings(settings):
    with open(SETTINGS_FILE, "w") as handle:
        json.dump(settings, handle)


def site():
    value = load_settings().get("site") or DEFAULT_SITE
    return value.rstrip("/")


# ------------------------------------------------------------------ login


def _keychain(*args):
    return subprocess.run(
        ["security"] + list(args), stdout=subprocess.PIPE, stderr=subprocess.PIPE, universal_newlines=True, timeout=15
    )


def login_matches_site(login, current_site):
    """
    A login is only ever sent back to the address that issued it. If the
    address in the settings is changed (by mistake, or because someone
    talked the photographer into it), the saved login is not handed to the
    new address; the photographer signs in there afresh. Logins saved before
    this check carry no address and belong to the default site.
    """
    issued = (login.get("site") or DEFAULT_SITE).rstrip("/")
    return issued == current_site


def load_login():
    """The saved login from the macOS keychain, if it belongs to the current address; else None."""
    if not shutil.which("security"):
        return None
    result = _keychain("find-generic-password", "-s", KEYCHAIN_SERVICE, "-a", "login", "-w")
    if result.returncode != 0 or not result.stdout.strip():
        return None
    try:
        login = json.loads(result.stdout.strip())
    except ValueError:
        return None
    if not isinstance(login, dict) or not login_matches_site(login, site()):
        return None
    return login


def save_login(login):
    """Keeps the login in the macOS keychain, noting which address it came from."""
    if not shutil.which("security"):
        raise RuntimeError("The macOS keychain is not available, so the login cannot be kept safely.")
    login = dict(login, site=site())
    _keychain("add-generic-password", "-U", "-s", KEYCHAIN_SERVICE, "-a", "login", "-w", json.dumps(login))


def forget_login():
    if shutil.which("security"):
        _keychain("delete-generic-password", "-s", KEYCHAIN_SERVICE, "-a", "login")


# ------------------------------------------------------------------- http


class ApiError(Exception):
    def __init__(self, message, status=0):
        Exception.__init__(self, message)
        self.status = status


def _send(method, path, body=None, token=None, multipart=None, timeout=60):
    headers = {"User-Agent": "CreativeCompanion-Resolve/1.0"}
    data = None
    if multipart is not None:
        boundary = "cc-" + uuid.uuid4().hex
        data = encode_multipart(multipart, boundary)
        headers["Content-Type"] = "multipart/form-data; boundary=" + boundary
    elif body is not None:
        data = json.dumps(body).encode("utf-8")
        headers["Content-Type"] = "application/json"
    if token:
        headers["Authorization"] = "Bearer " + token
    request = urllib.request.Request(site() + path, data=data, headers=headers, method=method)
    try:
        with urllib.request.urlopen(request, timeout=timeout) as response:
            text = response.read().decode("utf-8") or "{}"
            return json.loads(text)
    except urllib.error.HTTPError as error:
        try:
            message = json.loads(error.read().decode("utf-8"))["error"]["message"]
        except Exception:
            message = "Creative Companion answered with an error (%d)." % error.code
        raise ApiError(message, error.code)
    except urllib.error.URLError:
        raise ApiError("Creative Companion could not be reached. Check the internet connection.")


def encode_multipart(fields, boundary):
    """fields: list of (name, value) for text, or (name, (filename, bytes, content_type)) for files."""
    out = []
    for name, value in fields:
        out.append(("--%s\r\n" % boundary).encode())
        if isinstance(value, tuple):
            filename, content, content_type = value
            out.append(('Content-Disposition: form-data; name="%s"; filename="%s"\r\n' % (name, filename)).encode())
            out.append(("Content-Type: %s\r\n\r\n" % content_type).encode())
            out.append(content)
        else:
            out.append(('Content-Disposition: form-data; name="%s"\r\n\r\n' % name).encode())
            out.append(str(value).encode("utf-8"))
        out.append(b"\r\n")
    out.append(("--%s--\r\n" % boundary).encode())
    return b"".join(out)


_hosted = {}


def is_hosted():
    """True when the companion is the hosted version, which needs a login."""
    if site() not in _hosted:
        try:
            _hosted[site()] = _send("GET", "/api/auth/me").get("hosted", True) is not False
        except ApiError:
            return True
    return _hosted[site()]


def token():
    """A current access token, renewing the login when it is about to expire. None when signed out."""
    login = load_login()
    if not login or not login.get("accessToken"):
        return None
    if login.get("expiresAt", 0) - time.time() > 120:
        return login["accessToken"]
    try:
        renewed = _send("POST", "/api/plugin/refresh", {"refreshToken": login.get("refreshToken", "")})["login"]
    except (ApiError, KeyError):
        forget_login()
        return None
    save_login(renewed)
    return renewed["accessToken"]


def call(method, path, body=None, multipart=None):
    if not is_hosted():
        return _send(method, path, body, None, multipart)
    current = token()
    if not current:
        raise ApiError("Sign in first.", 401)
    return _send(method, path, body, current, multipart)


def email_code(email):
    return _send("POST", "/api/auth/sign-in", {"email": email})


CONNECT_CODE = re.compile(r"^[A-Za-z]{4}-?[A-Za-z]{4}$")


def is_connect_code(code):
    """A code from the app (letters, like KMTR-QWHX), not the digits from the sign-in email."""
    return bool(CONNECT_CODE.match(re.sub(r"\s+", "", code or "")))


def sign_in(email, code):
    """Signs in with a connect code from the app (no email needed), or with the email and its emailed code."""
    code = re.sub(r"\s+", "", code or "")
    if is_connect_code(code):
        login = _send("POST", "/api/plugin/redeem", {"code": code, "app": "resolve"})["login"]
    else:
        login = _send("POST", "/api/plugin/verify", {"email": email, "code": code})["login"]
    save_login(login)
    return login


def sign_out():
    login = load_login()
    if login and login.get("accessToken"):
        try:
            _send("POST", "/api/plugin/sign-out", {"refreshToken": login.get("refreshToken", "")}, login["accessToken"])
        except ApiError:
            pass
    forget_login()


# --------------------------------------------------------------- timeline


def _fps(timeline, project):
    for source in (timeline, project):
        try:
            value = float(source.GetSetting("timelineFrameRate"))
            if value > 0:
                return value
        except Exception:
            continue
    return 24.0


def frames_to_timecode(frames, fps):
    """Frames to HH:MM:SS:FF at the timeline's nominal rate (23.976 counts as 24)."""
    rate = int(round(fps))
    frames = max(0, int(frames))
    return "%02d:%02d:%02d:%02d" % (frames // (rate * 3600), (frames // (rate * 60)) % 60, (frames // rate) % 60, frames % rate)


def timecode_to_frames(timecode, fps):
    parts = [int(p) for p in re.split(r"[:;]", timecode or "00:00:00:00")]
    while len(parts) < 4:
        parts.insert(0, 0)
    rate = int(round(fps))
    return ((parts[0] * 60 + parts[1]) * 60 + parts[2]) * rate + parts[3]


def _clip_property(item, key):
    try:
        media = item.GetMediaPoolItem()
        return (media.GetClipProperty(key) or "") if media else ""
    except Exception:
        return ""


def _clip_id(item, index):
    """A stable id for a clip on this timeline: its media id plus where it starts."""
    media_id = ""
    try:
        media = item.GetMediaPoolItem()
        media_id = media.GetMediaId() if media else ""
    except Exception:
        media_id = ""
    raw = "rv-%s-%s" % (media_id or ("clip%d" % index), item.GetStart())
    return re.sub(r"[^A-Za-z0-9-]", "", raw)[:64]


def collect_timeline(project, timeline):
    """The clips on the timeline's video tracks, in order, with markers falling inside each."""
    fps = _fps(timeline, project)
    timeline_start = timeline.GetStartFrame()
    timeline_markers = timeline.GetMarkers() or {}
    clips = []
    for track in range(1, (timeline.GetTrackCount("video") or 0) + 1):
        for item in timeline.GetItemListInTrack("video", track) or []:
            start, end = item.GetStart(), item.GetEnd()
            markers = []
            for frame, info in sorted(timeline_markers.items(), key=lambda pair: float(pair[0])):
                absolute = timeline_start + float(frame)
                if start <= absolute < end:
                    markers.append({"frame": int(absolute), "name": info.get("name", ""), "note": info.get("note", "")})
            for frame, info in sorted((item.GetMarkers() or {}).items(), key=lambda pair: float(pair[0])):
                # Clip markers count from the clip; keep them inside it on the timeline.
                at = min(max(int(start + float(frame)), start), max(start, end - 1))
                markers.append({"frame": at, "name": info.get("name", ""), "note": info.get("note", "")})
            keywords = [k.strip() for k in re.split(r"[,;]", _clip_property(item, "Keywords")) if k.strip()]
            clips.append({
                "id": _clip_id(item, len(clips)),
                "name": item.GetName() or "",
                "start": start,
                "end": end,
                "seconds": round((end - start) / fps, 1),
                "color": (item.GetClipColor() or "").lower(),
                "flags": list(item.GetFlagList() or []),
                "keywords": keywords[:30],
                "markers": markers,
            })
    clips.sort(key=lambda clip: (clip["start"], clip["id"]))
    return {"name": timeline.GetName() or "", "fps": fps, "clips": clips}


def session_photos(info):
    """The clips in the shape the companion keeps for a session."""
    photos = []
    for clip in info["clips"]:
        names = [m["name"] for m in clip["markers"] if m["name"] and not re.match(r"^Marker \d+$", m["name"])]
        notes = [m["note"] for m in clip["markers"] if m["note"]]
        photos.append({
            "lrId": clip["id"],
            "name": clip["name"][:200],
            "rating": 0,
            "pick": "pick" if clip["flags"] else None,
            "label": clip["color"] if clip["color"] in LABELS else "",
            "keywords": clip["keywords"],
            "caption": "; ".join(notes)[:1000],
            "title": "; ".join(names)[:200],
            "edits": "",
            "seconds": clip["seconds"],
        })
    return photos


def choose_stills(info, limit=MAX_STILLS):
    """Where to take stills: at each clip's markers first, then the middle of the longest clips. One per clip, in timeline order."""
    chosen = {}
    for clip in info["clips"]:
        if clip["markers"] and len(chosen) < limit:
            chosen[clip["id"]] = clip["markers"][0]["frame"]
    for clip in sorted(info["clips"], key=lambda c: -(c["end"] - c["start"])):
        if len(chosen) >= limit:
            break
        if clip["id"] not in chosen:
            chosen[clip["id"]] = (clip["start"] + clip["end"]) // 2
    order = {clip["id"]: clip["start"] for clip in info["clips"]}
    return sorted(chosen.items(), key=lambda pair: order[pair[0]])


def shrink(path, edge, out):
    """A JPEG copy no larger than edge pixels on its longest side, using macOS's sips."""
    result = subprocess.run(
        ["sips", "-s", "format", "jpeg", "-s", "formatOptions", "82", "-Z", str(edge), path, "--out", out],
        stdout=subprocess.PIPE, stderr=subprocess.PIPE, timeout=60,
    )
    if result.returncode != 0 or not os.path.exists(out):
        raise RuntimeError("Could not prepare a still for sending.")
    return out


def send_timeline(project, timeline, project_id, report=lambda message: None):
    """Sends the timeline to the shoot. Returns (clips sent, stills sent)."""
    info = collect_timeline(project, timeline)
    if not info["clips"]:
        raise ApiError("This timeline has no clips on its video tracks.")
    report("Sending %d clips…" % len(info["clips"]))
    session = call("POST", "/api/projects/%s/lightroom" % project_id,
                   {"action": "start", "source": "resolve", "timeline": info["name"]})["session"]
    call("POST", "/api/projects/%s/lightroom" % project_id,
         {"action": "update", "sessionId": session["id"], "seen": len(info["clips"]), "photos": session_photos(info)})

    stills = 0
    folder = tempfile.mkdtemp(prefix="creative-companion-")
    original = timeline.GetCurrentTimecode()
    start_tc = timecode_to_frames(timeline.GetStartTimecode(), info["fps"])
    exporter = getattr(project, "ExportCurrentFrameAsStill", None)
    try:
        if exporter is None:
            report("This version of Resolve cannot export stills from a script; clips and notes were sent.")
        else:
            for index, (clip_id, frame) in enumerate(choose_stills(info)):
                report("Still %d…" % (index + 1))
                offset = frame - timeline.GetStartFrame()
                timeline.SetCurrentTimecode(frames_to_timecode(start_tc + offset, info["fps"]))
                raw = os.path.join(folder, "%s.png" % clip_id)
                if not exporter(raw) or not os.path.exists(raw):
                    continue
                photo = shrink(raw, PHOTO_EDGE, os.path.join(folder, "%s.jpg" % clip_id))
                thumb = shrink(raw, THUMB_EDGE, os.path.join(folder, "%s-thumb.jpg" % clip_id))
                with open(photo, "rb") as handle_photo, open(thumb, "rb") as handle_thumb:
                    fields = [
                        ("photo", ("%s.jpg" % clip_id, handle_photo.read(), "image/jpeg")),
                        ("thumb", ("thumb.jpg", handle_thumb.read(), "image/jpeg")),
                        ("lrId", clip_id),
                    ]
                try:
                    call("POST", "/api/projects/%s/photos" % project_id, multipart=fields)
                    stills += 1
                except ApiError as error:
                    if "up to" in str(error):
                        break
                    raise
    finally:
        if original:
            timeline.SetCurrentTimecode(original)
        shutil.rmtree(folder, ignore_errors=True)
        try:
            call("POST", "/api/projects/%s/lightroom" % project_id, {"action": "stop", "sessionId": session["id"]})
        except ApiError:
            pass
    return len(info["clips"]), stills


# --------------------------------------------------------------------- ui


def run_window(resolve, ui, dispatcher):
    """The script's window: sign in, choose a shoot, send the timeline."""
    project = resolve.GetProjectManager().GetCurrentProject()
    timeline = project.GetCurrentTimeline() if project else None
    window = dispatcher.AddWindow(
        {"ID": "CC", "WindowTitle": "Creative Companion", "Geometry": [200, 200, 460, 350]},
        ui.VGroup([
            ui.Label({"ID": "Status", "Text": "", "WordWrap": True}),
            ui.HGroup([ui.Label({"Text": "Email", "Weight": 0.25}), ui.LineEdit({"ID": "Email", "Weight": 0.75})]),
            ui.HGroup([ui.Button({"ID": "SendCode", "Text": "Email me a code"})]),
            ui.HGroup([ui.Label({"Text": "Code", "Weight": 0.25}), ui.LineEdit({"ID": "Code", "Weight": 0.75})]),
            ui.HGroup([ui.Button({"ID": "SignIn", "Text": "Sign in"}), ui.Button({"ID": "SignOut", "Text": "Sign out"})]),
            ui.HGroup([ui.Label({"Text": "Shoot", "Weight": 0.25}), ui.ComboBox({"ID": "Shoot", "Weight": 0.75})]),
            ui.Button({"ID": "Send", "Text": "Send this timeline"}),
            ui.Label({
                "Text": "Sends the clips with your marker notes and up to 12 stills. Never the video. "
                        "Nothing is sent until you press Send.",
                "WordWrap": True,
            }),
        ]),
    )
    items = window.GetItems()
    shoots = []

    def status(message):
        items["Status"].Text = message

    def load_shoots():
        del shoots[:]
        items["Shoot"].Clear()
        name = timeline.GetName() if timeline else "Shoot from Resolve"
        shoots.append(("new", name))
        items["Shoot"].AddItem("A new shoot: " + name)
        try:
            for project_summary in call("GET", "/api/projects").get("projects", []):
                shoots.append((project_summary["id"], project_summary["name"]))
                items["Shoot"].AddItem(project_summary["name"])
            status("Signed in. Choose the shoot, then Send this timeline.")
        except ApiError as error:
            status(str(error))

    def on_send_code(_event):
        try:
            email_code(items["Email"].Text.strip())
            status("Check your email for the code, then enter it and press Sign in.")
        except ApiError as error:
            status(str(error))

    def on_sign_in(_event):
        try:
            sign_in(items["Email"].Text.strip(), items["Code"].Text)
            load_shoots()
        except (ApiError, KeyError, RuntimeError) as error:
            status(str(error) or "Could not sign in.")

    def on_sign_out(_event):
        sign_out()
        status("Signed out.")

    def on_send(_event):
        if not timeline:
            return status("Open a timeline first.")
        try:
            choice, name = shoots[items["Shoot"].CurrentIndex]
            project_id = choice
            if choice == "new":
                project_id = call("POST", "/api/projects", {"name": name or "Shoot from Resolve"})["project"]["id"]
            clips, stills = send_timeline(project, timeline, project_id, status)
            status("Sent %d clips and %d stills. Open the shoot in Creative Companion." % (clips, stills))
            load_shoots()
        except (ApiError, RuntimeError, IndexError) as error:
            status(str(error) or "Could not send the timeline.")

    window.On.CC.Close = lambda _event: dispatcher.ExitLoop()
    window.On.SendCode.Clicked = on_send_code
    window.On.SignIn.Clicked = on_sign_in
    window.On.SignOut.Clicked = on_sign_out
    window.On.Send.Clicked = on_send

    if not is_hosted() or token():
        load_shoots()
    else:
        status("Signed in to Creative Companion already? Make a code there (Settings > Export from > Connect), "
               "put it in Code and press Sign in. Otherwise enter your email and press Email me a code.")
    window.Show()
    dispatcher.RunLoop()
    window.Hide()


def main():
    resolve_app = globals().get("resolve")
    if resolve_app is None:
        import DaVinciResolveScript as dvr  # noqa: available when run inside Resolve

        resolve_app = dvr.scriptapp("Resolve")
    fusion = resolve_app.Fusion()
    ui = fusion.UIManager
    bmd_module = globals().get("bmd")
    if bmd_module is None:
        import BlackmagicFusion as bmd_module  # noqa: available when run inside Resolve
    run_window(resolve_app, ui, bmd_module.UIDispatcher(ui))


if __name__ == "__main__" and os.environ.get("CC_RESOLVE_TEST") != "1":
    main()
