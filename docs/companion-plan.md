# Creative Companion V1: the companion beside Lightroom

Plan approved by the founder on 2026-11-24, with the decisions recorded
below. **Phase 1 is built and live** (PRs #41 look and layout, #42 writing
and photo verdicts with photo re-picks and blog photos, #43 TikTok Reel
script, #44 voice commands and privacy page), checked on the live site and
by the 25 live checks. **Phase 2 is built and deployed** (PR #45, live
checks 35/35 including 10 for the plugin), with sign-in by emailed code
instead of a pairing code, so the website still never holds the secret key
(founder's choice, 2026-11-25; see `docs/lightroom-plugin.md`). 2026-12-08:
an optional connect code from Settings was added for people already
signed in to the app; it needs the secret key on the server and is off
without it. The plugin
has not yet run inside Lightroom Classic. The Supabase Magic Link template
now includes the code (checked with a real email, 2026-11-25). **Phase 3 is built and
deployed** (PR #46): a DaVinci Resolve Studio script that sends a timeline
(clips, marker notes, up to 12 stills) to a wedding; tested against a fake
Resolve, not yet run inside Resolve (see `docs/resolve-script.md`). No
secrets in this file.

## The vision, in one paragraph

The photographer edits in Lightroom Classic. Creative Companion sits beside
it as a compact panel, understands what they are doing in the editing
session, and has three drafts ready: a social post, a blog post and a TikTok
Reel script, each with photos it chose. The photographer reviews by saying
yes or no, separately for the writing and for the photos ("yes to the
writing, no to the photos"), by voice or with a tap. It learns their voice
as they go. There are two ways to use it:

- **Alongside:** open while editing; drafts appear and improve as the
  session goes on.
- **Later:** come back after the session; everything that was captured is
  there, and drafts are written from it.

Photos can also be uploaded by hand, as today, in either mode.

Reference image: the founder's mock-up (Photo Editor on the left, "AI
companion" panel on the right).

## How this differs from the agreed V1

| Area | Agreed V1 | This plan |
| --- | --- | --- |
| Outputs | Narrative, Instagram carousel, blog draft | Social post, blog post, **TikTok Reel script** (new) |
| Review | Edit text, Keep/Change per part, approve | **Yes/No for writing and for photos**, separately; editing still possible |
| Photos in drafts | Carousel photos chosen by AI, changed by hand | AI chooses photos for each output and **re-chooses on "no"** (new) |
| Voice | Voice notes (dictation) | Voice notes plus **spoken commands** (new) |
| Context | Uploaded photos, typed details and notes | Plus **the Lightroom Classic session** (phase 2, new) |
| Layout | Long six-step web page | **Compact companion panel** that fits beside the editor |

The new outputs, commands and Lightroom capture are scope changes, and the
Lightroom capture changes what data the app collects. Each needs the
founder's approval, as set out in the release brief.

## Phases

### Phase 1: the companion (web app only)

Everything except Lightroom. Usable straight away in a narrow window beside
Lightroom, with uploaded photos. Also works on a phone.

**Screens**

1. **Weddings list.** Each wedding with a cover photo, its status ("3 drafts
   ready", "Waiting for photos") and when it was last worked on. "New
   wedding" at the top.
2. **Companion panel** (one wedding). Matches the mock-up:
   - Header: wedding name, a **"Learning your voice"** indicator (opens what
     it has learned), and a menu (brand voice, privacy, delete).
   - **Output tabs** with status dots: Social Post, Blog Post, TikTok Reel
     Script. Grey means not written, amber means ready for review, green
     means approved. A line under the tabs: "3 drafts ready".
   - **Draft card:**
     - the chosen photos (a strip, tap to enlarge)
     - the writing
     - two chips: "Writing approved / waiting" and "Photos approved /
       waiting"
   - **"Ready for your review" card:** big **Yes** and **No** buttons, plus
     "Just say yes or no". A **No** asks what to change (optional, by voice
     or typing), then rewrites only the part said no to. For example, "no to
     the photos" re-chooses the photos and leaves the approved writing as it
     is. While that runs, the card shows "Choosing new photos…" with the
     candidates fading in.
   - **Voice bar** at the bottom: hold to talk (or tap the mic, then tap
     again to stop). What was understood is shown as a line such as
     "Yes to the writing, no to the photos", with a moment to undo before it
     acts. Typing in the same bar works too.
3. **Wedding sheet** (opens from the panel): what the drafts are written
   from. It holds photos (upload or drag in), confirmed details, notes, voice
   notes and the companion's questions. In phase 2 this is also where the
   Lightroom session appears.

**The story.** Today the blog and carousel are written from an approved
narrative, which keeps facts consistent. In the panel the story becomes a
short "Story" card above the tabs: "Check the story: everything is written
from it". Approving it (Yes) writes all three drafts at once. *Decision 1
below.*

**Look and feel.** As in the mock-up:
- soft frosted-glass panels on a warm gradient
- rounded cards and the system font
- coloured output icons, generous spacing and large tap targets

The current plain style is replaced throughout, including sign-in and the
privacy page.

**New behaviour behind it**

- **TikTok Reel script** (new draft type). It has:
  - a hook for the first seconds
  - a shot list in order, each shot tied to a chosen photo, with a
    suggested duration and on-screen text
  - optional voiceover lines
  - a caption

  It follows the same factual rules as the other drafts: nothing invented,
  only confirmed details, notes and what the photos show. *Decision 3.*
- **Separate verdicts for writing and photos.** Each draft keeps
  `writingApproved` and `photosApproved`. It is approved when both are yes.
  Edits to the text clear the writing approval, as now.
- **Re-choosing photos.** A smaller AI request that only picks photos (and
  their order) for one draft, given the reason for the "no" if any. The
  writing is kept. The blog post gets chosen photos too (*Decision 2*).
- **Spoken commands.** The recording goes to ElevenLabs for transcription,
  exactly like voice notes today. The text is then turned into a structured
  command by a short AI request, for example:
  `{ draft: "social", writing: "yes", photos: "no", reason: "more of the dancing" }`.
  The app shows what it understood and acts after a short undo window.
  It understands:
  - yes or no to the writing, the photos or both
  - changes ("make it shorter")
  - switching tabs
  - "write them again"

  Push-to-talk only: the microphone is never left listening.
- **Learning.** Every yes and no, and every reason, feeds the existing
  preference learning, so "Learning your voice" is real, not decoration.

**What stays the same:**
- storage (one document per wedding, private photo bucket)
- sign-in, isolation and deletion
- the providers (Anthropic for writing, ElevenLabs for voice)
- the factual checks that flag unconfirmed names and numbers, which now
  show on the draft card

**Usage limits.** Three drafts, photo re-picks and commands mean more AI
requests per wedding. The current limit is 40 per user per day. Suggest 80
(one SQL line). *Decision 4.*

**Privacy page:** updated to mention spoken commands. They go to the same
two services as today, so this is not a new privacy model.

**How phase 1 is checked**
- **Unit tests** for:
  - the new draft type and its factual rules
  - writing and photo verdicts
  - photo re-picks keeping approved writing
  - the command parser (with the AI mocked)
  - limits counting each request
- **Live:** the existing 25 checks, plus new ones for the reel and the
  verdicts.
- **On the live site:** screens checked at laptop width, at panel width
  (about 420 px) and on a phone, with screenshots for the founder.
- **One real end-to-end wedding** on the live site with the real AI, before
  inviting the photographer.

**Delivered as** several PRs, each reviewable on its own:
1. look and layout
2. verdicts and photo re-picks
3. TikTok Reel script
4. spoken commands
5. privacy and docs

### Phase 2: Lightroom Classic session capture (needs privacy approval)

A Lightroom Classic **plug-in** (installed once through Lightroom's Plug-in
Manager).

- **Pairing:** the companion shows a one-time code; the plug-in exchanges it
  for a device key that only allows sending session data for that account.
  The key can be revoked from the companion. The secret Supabase key is
  never involved.
- **Recording only when asked:**
  - "Start session" and "Stop session" in Lightroom's menu, with a visible
    "Recording session" indicator in the companion.
  - Nothing is captured outside a session.
- **What it reads:** while a session runs, the plug-in checks a few times a
  second (Lightroom has no reliable change notification). It reads:
  - which photo is selected
  - ratings, flags and picks
  - keywords and captions
  - a summary of edits (for example "warmer, brighter, cropped")
  - time spent per photo
- **What it sends:**
  - small copies (1568 px and a thumbnail) of photos that are picked,
    flagged or rated 4+ stars
  - never the RAW files
- **Alongside mode:** drafts start once there are enough picks, and update as
  the selection changes. The panel shows "Following your session: 14 picks".
- **Later mode:** the session's picks, edits and notes become the wedding's
  material. Opening it later writes the drafts.
- **Privacy:**
  - the page and the in-app notices describe exactly what is captured
  - captured data is deleted with the wedding
  - the photographer can review and remove anything captured

Approval needed: recording editing activity and automatic upload of selected
photos (*Decision 6*).

### Phase 3: video (if in V1)

Resolve's scripting is only available in the paid **Studio** edition since
version 21.1. Options:
- a Resolve Studio script that captures the timeline, markers and selected
  clips, similar to phase 2
- or uploaded clips, from which the app extracts still frames for the AI

*Decision 5.*

## Decisions (founder, 2026-11-24)

1. **Story first: yes.** Approving the story writes all three drafts from it.
2. **Photos in the blog post: yes.** The AI picks 3–6, with the same yes/no.
3. **TikTok Reel script: as listed, plus music suggestions.** Suggestions
   describe the mood, tempo and genre to look for in TikTok's sound library;
   they do not name specific songs, so nothing implies a licence.
4. **Daily AI limit: stays at 40** per user per day. Phase 1 should keep
   requests per wedding low: the story then one request per draft, photo
   re-picks only on "no", and spoken commands parsed without an extra AI
   request where the wording is simple (yes/no/writing/photos).
5. **Video in V1: yes, in DaVinci Resolve Studio** (the paid edition),
   the major version before the current one. Its scripting interface is
   available in Studio, so phase 3 can read the timeline the same way phase 2
   reads Lightroom.
6. **Phase 2 privacy change: approved.** The plug-in may record editing
   activity during a session the photographer starts, and upload small copies
   of picked photos. The privacy page is updated before it ships.

## Risks

- **Bigger V1:** the trial starts later, unless the photographer starts on
  the current app while phase 1 is built (it stays live and unchanged until
  then).
- **Voice commands can mishear.** Every command is shown before it acts, with
  undo.
- **Lightroom's plug-in interface** has quirks. Reported examples:
  - stale selection right after an import
  - edit settings that need a short delay before they can be read

  Phase 2 starts with a small spike to confirm what can be read reliably.
- **More AI requests** mean higher Anthropic costs. The Hosted workspace's
  $50 monthly limit still caps it.
