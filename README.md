# Creative Companion

Creative Companion helps a photographer turn a shoot into posts written in
their own voice: an Instagram post or carousel, a blog post and a TikTok
script. The photographer checks and approves every word. The app never
publishes anything for them.

A small character, "the companion" (two overlapping squares with eyes),
lives in the app. He points out typos and other things worth fixing, offers
one-tap fixes, and learns the photographer's style over time. His mood and
movement are decoration only: they never change the quality or speed of his
help.

New to the code? Read [docs/how-the-code-works.md](docs/how-the-code-works.md)
next. It explains the app in plain language, maps every folder, and lists
the words the code uses for things (for example, a "shoot" on screen is a
`Project` in the code).

## What a photographer does with it

1. **Bring in a shoot.** Export from Lightroom Classic (with the plugin in
   `lightroom/`) or DaVinci Resolve (with the script in `resolve/`), or add
   photos in the browser with **New shoot**.
2. **Say what it was.** Type or speak a few notes: who it was for, what
   happened, anything the photos can't show. Spoken notes are transcribed
   and shown for checking before they are used.
3. **Get drafts.** The app writes the story of the shoot first, then the
   posts from it, in the photographer's voice.
4. **Review.** Each draft is shown as it would look on the platform
   (Instagram, Facebook, X, Threads, LinkedIn, Bluesky, a blog on their own
   site, a 9:16 TikTok). The companion flags problems. The photographer
   edits, asks for changes ("shorter opening"), or approves.
5. **Post.** Copy the approved words and photos, or on a phone, tap
   **Post to Instagram** (or another app) to hand them over through the
   phone's share sheet.

Everything approved is kept under **Approved**. What the companion has
learned about the photographer's style (samples, habits, how they sound)
is shown, and can be added to, edited or forgotten, under **Teach me**.

## Two ways it runs

- **Local** (the default): one person, on their own computer. Data is kept
  in the git-ignored `data/` folder. There are no accounts, and the server
  only answers requests from this computer.
- **Hosted** (`CC_STORAGE=supabase`): the version at creative-companion.app,
  on Vercel. People sign in with an emailed link, and each person's data is
  kept in Supabase, where row-level security stops one account reading
  another's. AI use has per-person limits. Setup is in
  [docs/deployment.md](docs/deployment.md).

The code is the same. `src/lib/storage.ts` picks where data goes, and
`src/lib/auth.ts` handles sign-in when hosted.

## Run it on your computer

Requires Node.js 22 or later.

```bash
npm install
cp .env.example .env.local   # then fill in the keys you have (see below)
npm run dev                  # http://localhost:3000
```

Every setting is explained in `.env.example`. None are required:

- Without `ANTHROPIC_API_KEY` the app runs in **demo mode**: a built-in
  placeholder writer rearranges what you typed, so the whole workflow can be
  tried offline. The screen says so.
- Without a transcription service, voice notes return placeholder text and
  no audio leaves the computer.
- `AI_PROVIDER=mock TRANSCRIPTION_PROVIDER=mock npm run dev` forces both
  placeholders even when keys are set.

Recording needs a browser that allows the microphone on `localhost`. It is
tested in Chrome.

## Checks

```bash
npm run typecheck   # TypeScript
npm run lint        # ESLint
npm test            # automated tests (Vitest), in tests/
npm run build       # production build
npm run check:fast  # the quick ones, plus leaked keys, size limits and unused code
npm run check       # all of the above, plus the hosted build and how heavy each page is
```

The same checks run on GitHub for every pull request (the **Checks**
workflow). Vercel deploys only `main`; a pull request gets its own preview
site only when its branch name starts with `preview/`. See "What deploys"
in [docs/deployment.md](docs/deployment.md).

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

In the tester build, shoots stay in the `data/` folder on that Mac and are
not synced anywhere. Drafts are written by Anthropic's Claude, so a shoot's
photos, details and notes are sent to Anthropic when drafts are made. Voice
notes are transcribed on the Mac, and cloud transcription is off.

For development, add `CC_TESTING_TOOLS=on` (fictional creator profiles) and,
for cloud transcription, `CC_CLOUD_TRANSCRIPTION=on` to `.env.local`.

## How facts are kept separate from AI suggestions

- **Confirmed details** ("Confirmed by you") are the only things drafts may
  state as fact. **Notes** ("Your words") are the photographer's own account
  of the shoot.
- The AI is told never to invent names, places, vendors, dates, numbers or
  quotes, and to say which details, notes and photos each part of the story
  drew on.
- After a draft is written, and as it is edited, the app flags any
  capitalized name or number that does not appear in the details, notes,
  photo descriptions or shoot name (`src/lib/verify.ts`). The photographer
  can edit it out or confirm it as fact. Nothing is removed silently.
- Drafts are labeled as an AI draft, edited, or approved. Editing an
  approved draft withdraws its approval.
- Writing a draft again never replaces an edited or approved one without
  asking.

The flagging is a simple text check, not a fact checker. It misses an
invented name that is the first word of a sentence, numbers written as
words, and false statements made only of known words ("it rained"). Every
draft still needs reading before it is approved.

## Privacy and data

- **Local:** shoots and photos are stored only in `data/`. Delete the folder
  to delete everything. **Hosted:** each account's data is in Supabase, and
  only that account can read it.
- **Deleting a shoot** removes its photos, drafts and notes, and everything
  the companion learned from it. A preference the photographer explicitly
  asked it to remember is kept, because it's their standing rule; it can be
  forgotten on the Teach me page.
- **Photos:** the copy shown in the app is resized in the browser and
  re-encoded as JPEG, which removes embedded metadata such as GPS location.
  When hosted, the untouched original is also kept in the account's private
  storage (up to the storage plan's file size limit).
- **AI:** with a real key, making a draft sends the shoot's confirmed
  details, notes, photo descriptions and downscaled photos to Anthropic's
  API. Before using real client material, check Anthropic's current terms
  on data retention, and make sure client contracts allow sending images to
  a third-party processor.
- **Voice notes** are transcribed on this computer (Whisper) or, when cloud
  transcription is on, by ElevenLabs. The app holds audio in memory only and
  never writes it to disk; only the transcript you approve is saved.
  ElevenLabs keeps what it receives for a period under its own policy. The
  app asks it to delete each transcript afterwards, and says if that wasn't
  confirmed.
- **Keys** live in `.env.local` (or the host's settings), are read only on
  the server, and are never sent to the browser or committed.
- **Security headers** (`src/lib/securityHeaders.ts`) limit what pages may
  load and contact. Locally the API only answers `localhost` and refuses
  requests from other websites (`src/lib/http.ts`).
