# Tester acceptance check

Run this once on the tester's Mac, with a real wedding, before handing it
over. It takes about 30 minutes. Write the result beside each step: pass,
fail (and what you saw), or skipped.

## Before you start

- [ ] The tester has their own API key, not yours. In the Anthropic Console:
      create a workspace named "Testers", set its monthly spend limit (for
      example $50), then create one key per tester inside it, named after
      the tester. The limit caps only that workspace, and revoking one
      tester's key does not affect anyone else.
- [ ] The key reaches the tester separately from the zip, through a
      password manager share or in person, not in email or chat.
- [ ] The app was packaged with `npm run tester:package` (a zip of the
      committed code, with no keys or projects in it).
- [ ] Chrome is installed.
- [ ] Photos are exported from Lightroom as JPEG (PNG and WebP also work;
      HEIC straight from an iPhone works only when the app is opened in
      Safari; Chrome explains this and asks for a JPEG).

## 1. Install

- [ ] `npm run tester:setup` ends with "Ready". Note anything marked
      "skipped" or "stopped".
- [ ] `npm run tester:start` opens http://localhost:3000.
- [ ] The home page shows the privacy note, "Voice notes are transcribed on
      this Mac", and no fictional-creator controls.

## 2. One real wedding, start to finish

- [ ] Create a project named after the couple.
- [ ] Add 8 to 12 photos. Each shows up with a thumbnail.
- [ ] Add the confirmed details: couple, date, venue and at least two vendors.
- [ ] Type one note.
- [ ] Record a voice note of about a minute, and say the couple's names.
      Transcribe it. Correct any name the app points out, then save it.
- [ ] Generate the narrative. It arrives without an error, and nothing in it
      is invented. Anything flagged as "not in your confirmed details" is
      either real or gets fixed.
- [ ] Edit one sentence, then approve.
- [ ] Generate the carousel and the blog draft. Both come from the approved
      narrative.
- [ ] Edit both, approve, then copy one and download one as Markdown.
- [ ] Note the time shown at the Export step: ______ minutes.

## 3. Recovery

- [ ] Quit the app (Control-C), start it again: the project is still there.
- [ ] Turn off Wi-Fi and generate: you get a readable error, and nothing is
      lost. Turn Wi-Fi back on and the retry works.
- [ ] Create a throwaway project, then delete it: it disappears.

## 4. Afterwards

- [ ] When testing ends, revoke the tester's key in the Console.

## 5. Ask the tester (after they have used it on their own)

1. Would you post the blog draft with only light edits? What did you change?
2. Where did the app slow you down or confuse you?
3. Would you use it on your next wedding without being asked?
