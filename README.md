# Creative Companion

A local, single-user web app that helps a wedding photographer turn a wedding
they photographed into reviewed marketing drafts. "Creative Companion" is a
temporary project name.

The photographer stays in control throughout: they confirm the facts, edit
every draft, and approve before anything can be exported. Nothing is published
by the app.

## What Milestone 1 does

1. Create a wedding project.
2. Add up to 12 photos.
3. Enter confirmed wedding details and your own creative notes.
4. Generate a proposed wedding narrative with an AI provider.
5. Review and edit the narrative, then approve it.
6. Generate an Instagram carousel concept with captions, and a blog draft,
   both from the approved narrative.
7. Edit them.
8. Approve, then copy or download the approved drafts as Markdown.

## What Milestone 2 adds

Voice notes, as another way to fill in step 3. Typed notes work exactly as
before.

1. Click **Record a voice note**. Recording only ever starts from that click,
   shows a red indicator and a timer, and stops at five minutes or when you
   leave the tab.
2. Stop, then choose **Transcribe** or **Discard**. Nothing leaves the
   browser until you choose Transcribe.
3. Read the transcript and correct it, especially names.
4. **Save as a note.** It becomes a creative note marked "Spoken" and is
   used for drafts like any other note.

The transcriber is told your confirmed names (couple, venue, vendors) to
help it spell them. Sounds it detects, such as laughter, and word timings
are stored beside the note but are left out of its text and are never sent
to the writing AI. The app does not turn how you sounded into claims about
how you felt.

The Export step shows roughly how long the project took from creation to
first export, for comparing against typing.

## Brand voice (optional)

Open **Brand voice** from the home page to teach the app how your studio
writes. It is set once and applies to every project.

1. Paste three to five pieces you have published and are proud of, marking
   each as a blog post or an Instagram caption.
2. **Create a profile.** The AI describes how you write: tone, vocabulary,
   sentence structure, storytelling, how you open and close, and what you
   avoid, with blog and caption habits kept apart.
3. Edit the profile until it is right, then approve it.

From then on new drafts follow the approved profile, and carry a "Brand
voice" badge. Editing the profile withdraws approval until you approve it
again. Without an approved profile, drafts are requested exactly as before.

The profile describes style only:

- Samples are sent to the AI once, to write the profile. They are never
  sent when drafting a wedding; only the short profile is.
- The profile writer is told to replace every name, place, vendor and year
  with a placeholder, and the page warns you if a name from a sample still
  appears in the profile.
- Nothing in the profile or samples counts as a confirmed fact, so if a name
  from an old post did turn up in a draft, the usual "not in your confirmed
  details" check would flag it.
- The profile may change voice conventions such as "I" or "we" and emoji. It
  cannot relax the rules against inventing facts or feelings.

To check whether the profile helps, see `experiments/brand-voice/`.

## For testers

Setup takes one command and about ten minutes (most of it downloading
on-device transcription). You need a Mac, [Node.js](https://nodejs.org) LTS
and, for voice notes, [Homebrew](https://brew.sh).

You will get a zip from the founder and, separately, your own API key.
Unzip it, open Terminal in the `creative-companion` folder, then:

```bash
npm run tester:setup   # once: packages, API key, transcription, build
npm run tester:start   # every time: opens http://localhost:3000
```

What to expect in this version:

- It runs on this Mac only. Projects stay in the `data/` folder here; they
  are not synced or backed up anywhere, and another computer cannot see them.
- Drafts are written by Anthropic's Claude, so the photos, details and notes
  in a project are sent to Anthropic when you generate.
- Voice notes are transcribed on this Mac. Cloud transcription is turned off.
- There is no Lightroom or Resolve connection yet: add photos and export
  drafts by hand. Nothing is ever published for you.
- It is tested in Chrome.

For development, add `CC_TESTING_TOOLS=on` (fictional creator profiles) and,
if you want cloud transcription, `CC_CLOUD_TRANSCRIPTION=on` to `.env.local`.

## Hosted version

The same app can run hosted for invited trial users: sign-in by email link,
each user's data in Supabase behind row-level security, and per-user AI
limits. Set `CC_STORAGE=supabase`; everything else is in
[docs/deployment.md](docs/deployment.md). The local version (above and below)
is unchanged and needs none of it.

## Run it

Requires Node.js 22 or later.

```bash
npm install
cp .env.example .env.local   # then add ANTHROPIC_API_KEY (and ELEVENLABS_API_KEY with CC_CLOUD_TRANSCRIPTION=on)
npm run dev                  # http://localhost:3000
```

Without a key the app runs in **demo mode**: a built-in placeholder writer
rearranges what you typed so the whole workflow can be tried offline. The
screen says so clearly. Likewise, without Whisper installed (and cloud transcription off) voice notes
return placeholder text and no audio leaves the computer.

Recording needs a browser that allows the microphone on `localhost`. It is
tested in Chrome. Safari records in a different format (MP4), which the
transcriber accepts, but Safari has not been tested by hand yet.

## Checks

```bash
npm run typecheck   # TypeScript
npm run lint        # ESLint
npm test            # automated tests (Vitest)
npm run build       # production build
npm run check       # all four in order
```

## How facts are kept separate from AI suggestions

- **Confirmed details** (green, "Confirmed by you") are the only things drafts
  may state as fact. **Creative notes** (blue, "Your words") are your own
  account of the day.
- The AI is instructed never to invent names, places, vendors, dates, numbers
  or quotes, and to say which details, notes and photos each paragraph of the
  narrative drew on.
- After generation, and as you edit, the app flags any capitalised name or
  number in a draft that does not appear in your details, notes, photo
  descriptions or project name. Flagged items are listed under the draft as
  "Not in your confirmed details or notes". You can edit them out or confirm
  them as fact. Nothing is removed silently.
- Drafts are labelled "AI draft, not yet reviewed", "Edited by you" or
  "Approved by you". Editing an approved draft withdraws its approval.
- Generating again never replaces an edited or approved draft without asking.

The flagging is a simple text check, not a fact checker. It will miss an
invented name that is the lone first word of a sentence, numbers written as
words, and false statements that use only known words ("it rained"). Read
every draft before approving it.

## Privacy and data

- Projects and photos are stored only on this computer, in `data/`, which is
  git-ignored. Delete the folder to delete everything.
- **Deleting a wedding** (the Delete button beside it on the home page)
  removes its photos, drafts and notes, and everything the companion learned
  from it: the feedback you gave on it is erased from the creator's learning
  file too. A preference you explicitly asked it to remember is kept, because
  it is your standing rule; forget it on the "What it has learned" page. A
  preference it only inferred from repeats on several weddings is dropped if
  too few of those weddings are left.
- **Deleting a creator** removes their brand voice, samples and learned
  preferences. A creator must have no weddings left first, and the default
  studio cannot be deleted.
- Photos are resized in the browser before upload and re-encoded as JPEG,
  which removes embedded metadata such as GPS location.
- **When you generate a draft with a real AI key, the project's confirmed
  details, notes, photo descriptions and the photos themselves (all of them,
  downscaled) are sent to Anthropic's API.** The blog draft is written from
  the approved narrative and details only; photos are not sent for it.
- Before using real client material, check Anthropic's current API terms for
  how long request data is retained and whether it is used for training, and
  make sure your client contract allows sending images to a third-party
  processor. Until then use synthetic or explicitly authorised media.
- **Brand voice.** Writing samples and the profile are stored in
  `data/studio.json` on this computer. Creating a profile sends the samples
  to Anthropic's API once. Drafting sends the profile, not the samples.
- **Voice notes.** When you choose Transcribe with a real ElevenLabs key,
  the recording is sent from your browser to this app's local server and on
  to ElevenLabs. This app holds the audio in memory only and never writes it
  to disk; only the transcript you approve is saved.
- **ElevenLabs does keep data.** By default it retains what it receives for
  a period under its privacy policy. Its Zero Retention Mode is for
  enterprise accounts only and is not used here, so this app does not offer
  zero retention and must not be described that way. After each
  transcription the app asks ElevenLabs to delete the stored transcript and
  tells you if that was not confirmed. That request covers the transcript;
  it has not been verified that it removes every copy of the audio.
- Turning off "Improve the models for everyone" in the ElevenLabs account
  stops recordings being used for training from then on. It is a separate
  thing from retention. The notice shown before the first recording says
  the account is set this way, so keep it set, or edit the notice.
- Voice notes are about real weddings. Avoid saying anything in a recording
  that you would not want a third party to hold.
- The API keys live in `.env.local`, are read only on the server, and are
  never sent to the browser or committed.
- The app is meant to run on `localhost`. It has no accounts or access
  control, so do not deploy it or expose it to a network.
- The API only answers requests addressed to `localhost`, `127.0.0.1` or
  `[::1]` and refuses requests sent by pages on other websites, so a web page
  you visit cannot use the running app. Opening the app by your network
  address (for example from a phone) is refused for the same reason.
  `CC_ALLOWED_HOSTS` (comma separated) adds host names, for a future hosted
  deployment only.

## How the code is organised

| Path | What it holds |
| --- | --- |
| `src/lib/types.ts` | The data model. Photos and context carry a `source` field (`"manual"` or `"voice"`) so editor imports can be added later. |
| `src/lib/store.ts` | Storage. The only file that knows projects are JSON files; swap it to change persistence. |
| `src/lib/service.ts` | Workflow rules: what may be generated, edited and approved, and parsing of AI output. |
| `src/lib/prompts.ts` | The text sent to the AI. |
| `src/lib/verify.ts` | The unconfirmed-name-and-number check. |
| `src/lib/ai/` | Provider interface, the Anthropic provider and the mock provider. |
| `src/lib/transcription/` | Transcription provider interface, the ElevenLabs provider and a placeholder. Add a file here to try another service. |
| `src/lib/voice.ts` | Checks an uploaded recording and returns a transcript for review. |
| `src/lib/recording.ts` | Recorder helpers that need no browser: format choice, error wording, limits. |
| `src/components/VoiceNote.tsx` | The recorder, the notice and transcript review. |
| `src/lib/brandVoice.ts` | The studio's writing samples and voice profile: storage, the profile request, the borrowed-name check and the style section added to drafts. |
| `src/components/StudioVoice.tsx` | The Brand voice page. |
| `experiments/brand-voice/` | A separate comparison of drafts with no profile, with the profile, and with full samples. Not part of the app. |
| `experiments/delivery-cues/` | A separate experiment on whether laughter and pauses help the writing. Not part of the app. |
| `src/app/api/` | Thin HTTP routes over the service. |
| `src/components/` | The screens. |
| `tests/` | Automated tests. |
| `docs/experiment-0/` | Consent form and prompt template for customer testing. |

## Not in this milestone

AI follow-up questions, any interpretation of tone or emotion in the app,
storing audio.

Lightroom or DaVinci Resolve integrations, screen monitoring or recording,
native apps, direct social publishing, analytics, accounts, deployment.
