# The DaVinci Resolve Studio script

Sends an edited timeline to a wedding (phase 3 of `docs/companion-plan.md`).
No secrets in this file.

## What it does

Run from **Workspace > Scripts > Creative Companion** in DaVinci Resolve
Studio (scripting is not available in the free version). A small window:

- **Sign in:** already signed in to the app? Settings > Export from >
  Connect makes a code (like KMTR-QWHX): put it in Code and press "Sign in",
  no email (`/api/plugin/redeem`, see docs/lightroom-plugin.md). Otherwise
  "Email me a code", then enter the code and "Sign in"
  (`/api/plugin/verify`). Same login as the Lightroom plugin; kept in the
  macOS keychain.
- **Wedding:** an existing one, or a new one named after the timeline.
- **Send this timeline:** nothing is sent before this. It sends
  - the clips on the video tracks in order, with length, marker names and
    notes (timeline markers and clip markers), flags, clip colour and
    keywords;
  - up to 12 stills: one per clip, at its first marker, then from the middle
    of the longest clips. Exported with Resolve's own still export, shrunk
    with macOS's `sips` to 1568 px plus a 640 px thumbnail. Rendered frames
    carry no location data. The video is never sent.
  - Sending again starts a new session on the same wedding; stills already
    sent are not added twice (each is tagged with the clip's media id and
    start frame).
  - The playhead is put back where it was.

In the companion the wedding shows "From your Resolve timeline", and the
drafts get a `DAVINCI RESOLVE TIMELINE` section: clips in order with marker
notes, which count as the photographer's own words.

## Install

1. Python 3 must be installed (Resolve's scripting uses it).
2. `npm run resolve:install` copies `resolve/Creative Companion.py` into
   `~/Library/Application Support/Blackmagic Design/DaVinci Resolve/Fusion/Scripts/Utility/`.
   (Or copy the file there by hand.)
3. Restart Resolve Studio. Workspace > Scripts > Creative Companion.

To use a local companion instead of the website, put
`{"site": "http://localhost:3000"}` in `~/.creative-companion-resolve.json`.

## Not yet verified

The script's logic is tested against a fake Resolve
(`resolve/tests/test_script.py`, run by `npm test`): collecting clips and
markers, choosing stills, timecodes, the upload format, the order of
requests, putting the playhead back, and a wedding that is already full. It
has not run inside Resolve. Things to confirm on the first run:

- `Project.ExportCurrentFrameAsStill` exists in this Resolve version (added
  in 18.5); without it the script still sends clips and notes and says so.
- The window (Resolve's UI manager) opens and the buttons respond.
- The clip property that holds keywords is called "Keywords".
- Clip marker positions line up with the clip on the timeline.
