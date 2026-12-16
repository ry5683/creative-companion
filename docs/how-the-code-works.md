# How the code works

A guide for someone who has never seen this code. Read the
[README](../README.md) first for what the app does. This page explains how
it is built, where each piece lives, and what the code's own words mean.

## The big picture

Creative Companion is one [Next.js](https://nextjs.org) app written in
TypeScript. It has three layers, and each lives in its own folder:

| Layer | Folder | What it does |
| --- | --- | --- |
| Screens | `src/app/*/page.tsx` and `src/components/` | What the photographer sees and clicks. These run in the browser. |
| API | `src/app/api/` | Small HTTP routes the screens call (for example `POST /api/projects/<id>/generate`). Each route reads the request, calls one function in `src/lib/`, and returns JSON. Routes hold almost no logic of their own. |
| Logic and data | `src/lib/` | The rules of the app: writing drafts with the AI, saving shoots, learning the photographer's style, checking drafts. Most files here are plain functions with no screen. |

Outside the web app:

| Folder | What it is |
| --- | --- |
| `lightroom/` | The Lightroom Classic plugin (Lua). It sends a summary of an editing session and copies of the best photos to the app. See [lightroom-plugin.md](lightroom-plugin.md). |
| `resolve/` | The DaVinci Resolve script (Python). It sends an edited timeline. See [resolve-script.md](resolve-script.md). |
| `supabase/migrations/` | The database setup for the hosted version (tables, private file buckets, who may read what). |
| `scripts/` | Command-line helpers: tester setup, packaging the plugin, adding accounts, building the email templates. |
| `tests/` | Automated tests, run with `npm test`. Each file is named after the part of the app it checks. |
| `experiments/` | One-off studies (for example, "does a brand-voice profile improve drafts?"). Not part of the app. |
| `public/` | Files served as-is: the spell-check dictionary, the Google Fonts index used to match a blog's fonts, email images. |
| `docs/` | Plans, deployment steps and this guide. |
| `.github/workflows/` and `vercel.json` | What runs on GitHub for each pull request (the **Checks** workflow) and which branches Vercel deploys. See "What deploys" in [deployment.md](deployment.md). |

## Signed-out visitors

Hosted, someone who isn't signed in and opens the site's address is sent
by `src/proxy.ts` to the public landing page at `/welcome`
(`src/app/welcome/`, `src/components/landing/`), and someone signed in who
opens `/welcome` goes to the app. Locally `/` is always the app and the
landing page is at `/welcome`. The landing page has "Sign in" and "Get
early access" (`POST /api/waitlist`, the `public.waitlist` table; limits
in `src/lib/publicLimits.ts`). Its live companion is the app's own Lively
companion (`LandingCompanion.tsx` mounts `LivelyCompanion` with a small
dock); as you scroll he flies beside each part marked `data-stop` and says
the line for it in `STOPS`. To add a part, give it a `<Perch id="<id>" />`
(the empty band he flies into) and add the line. The rest of the page
moves through `Alive.tsx`: mark an element `data-reveal` to rise in when
reached, `data-live` for a looping demo that plays only on screen, or
`data-drift` to drift with the scroll; the motion is in `landing.css`,
and less motion or "Keep still" turns it off. Pages that show none of the app
around them (sign-in, the post kit, a client's review link, the landing
page) are listed in `src/lib/publicPages.ts`.

The founder's admin board (`/admin`, [admin-board.md](admin-board.md))
shows people, plans, usage, AI cost and the feedback inbox. Its Usage
section includes the old Insights page (`src/components/InsightsView.tsx`,
`GET /api/insights`), which shows six numbers, from landing page to early access
through people coming back each week. They are counted by
`src/lib/analytics.ts` without cookies or trackers: website visitors by a
daily visitor code (the landing page's `CountVisit` beacon to
`/api/site-visit`), signed-in people as an event name with at most
one number. Nothing is counted with Do Not Track or Global Privacy Control.
To count something new, add its name to the `kind` check in the funnel
migration and to `AppKind`, then call `recordAppEvent()` where it happens.

## Plans and billing

Free, Creator and Studio are described once in `src/lib/plans.ts`. The
server checks them in `src/lib/billing/plan.ts` (`requireFeature()`,
`countNewShoot()`), and the counted allowances live in the database
(`plan_limits`). Payments go through Stripe (`src/lib/billing/stripe.ts`
and `account.ts`, routes under `src/app/api/billing/`). The companion is
never behind a plan. In the browser, `src/lib/planClient.ts` reads the
plan (`usePlan()`); the Plan page (`/plan`, `PlanSection.tsx`) shows it
with the plans side by side and is where people subscribe (from the
account menu, Settings, Home's plan line in `PlanNudge.tsx`), and whenever
the server refuses something for the plan, `UpgradeSheet.tsx` opens by
itself with one button to the next plan. Details and the Stripe setup are
in [plans-and-billing.md](plans-and-billing.md).

## Publish for you

Studio can connect Instagram, Facebook, Threads, LinkedIn, X, Bluesky, Pinterest and Google Business Profile
(Settings, Connected accounts) and post approved posts at a picked time.
Everything is in `src/lib/social/`: `accounts.ts` says what each platform
allows, `providers/` holds one file per platform's API, `seal.ts` encrypts
their sign-ins, `store.ts` keeps accounts and the Calendar (a table hosted,
a file locally), `publishServer.ts` connects, schedules and sends, and
`useConnections.ts` shares the account list in the browser (the green or
red dot on your photo in the top bar, and the account menu). A
job calls `/api/publish/run` every minute to send what's due. Nothing in it
is about photography, so other kinds of business can use it as is. Setup
for each platform is in [publishing.md](publishing.md).

**Replies in your voice** (Studio, `/replies`) uses the same connected
accounts: each provider's `fetchIncoming` reads new comments and messages,
`repliesServer.ts` sorts them and drafts replies in one AI call per batch
(kind `"replies"`), and `sendReply` sends the one the person approves.
`inbox.ts` holds the plain rules the page and the server share.

**Learning from results** (Studio): a day and a week after a post goes out,
`collectResults` (in `publishServer.ts`, run with publishing) asks each
platform how it did (`fetchResults` in each provider). `results.ts` turns
those numbers into plain findings, the person's best hours to post (used by
"Best time") and a short "what has worked" note for social post drafts
(`withResults` in `service.ts`).

**The monthly report** (Studio, `/report`) is written for people who don't
read reports. `monthlyReport.ts` measures the month's writing (approvals,
edits, words), `reportStory.ts` adds how the posts did and tells the month
in plain words: one headline sentence, three things to know and what to do
next. The page (`MonthlyReportView.tsx`) then shows the best post, every
post as a simple bar against the middle of the month, what works, the
writing numbers (each with a sentence saying what it means) and a short
glossary. No AI call.

**Results** (Studio, `/results`) is how your posts are doing, as numbers you
can open one by one. `GET /api/results` hands the page every published post
with results, and `postStats.ts` works out the rest in the browser: one tile
per measure (responses, people reached, views, likes, comments, shares,
saves, response rate, posts published, best time to post), a page for each
measure at `/results/<measure>` (`MetricView.tsx`: what it means, how it's
changing, week by week, by platform, best posts, what helps) and a page for
each post at `/results/post/<id>` (`ResultPostView.tsx`). Changes are
compared per post and platform by platform, so posting more, or on a
different platform, never reads as doing better or worse. The monthly
report's writing numbers open pages here too (`/results/first-try`...).

## The new Home (only for /new-look browsers)

A new Home is being built beside the old one. A browser that opened
`/new-look` gets the cookie `cc-new-look` and its "/" is rewritten to
`/new-home` (`src/proxy.ts`, `newLookFor()` in `src/lib/newHome.ts`);
everyone else sees the old Home. While it shows, the old chrome is not
mounted (`src/components/home/OldChrome.tsx`).

Companion leads it one piece at a time (`src/components/home/NewHome.tsx`):
the story screen shows three cards (post, blog, Reel), then each piece opens
on its own with his line and buttons in one strip (`Lead.tsx`). What he says
and which buttons show is pure logic in `src/lib/homeLead.ts`. "Not quite"
offers a few choices per piece; Reel pace changes need no AI, the rest make
one small rewrite of that piece only (`src/lib/notQuite.ts`, route
`/api/projects/[id]/not-quite`), and "Put it back" restores the last
version. "Every time" turns the last change into a rule (`/feedback`,
scope creator). The tiles under each piece open pop-ups (`Sheets.tsx`):
photo order (drag or Earlier/Later), shape, and where it goes
(`src/lib/places.ts`, saved as `places` on the project). Once all three are
approved, "Post or download" leads to posting it yourself
(`PostYourself.tsx`): save everything (a ZIP built in the browser,
`src/lib/zipWrite.ts` + `src/lib/handOff.ts`, or the share sheet on a phone),
pick a place, then numbered steps per platform from
`src/lib/postYourself.ts`. Posting for you stays "coming soon" until the
platforms approve the app (`DIRECT_POSTING`). The pieces themselves are in
`Pieces.tsx`, the look in `new-home.css` scoped to `.nh`. Tests:
`tests/new-home.test.ts`, `tests/home-lead.test.ts`.

Setup happens on this Home, not on screens of its own (`src/lib/firstSetup.ts`).
With no shoots yet, Home asks for photos (`FirstShoot.tsx`, four or more, or
the sample shoot); he looks at them and writes the first shoot plainly from
the photos alone (`photosOnly` on `/generate`). Then, for someone who hasn't
taught him anything yet (`/api/quickstart` offer), his strip asks "How would
you say it?": speak or type it in a pop-up (`Setup.tsx`), and all three pieces
are rewritten in their words, with Not quite putting all three back
(`src/lib/yourWords.ts`, `/api/projects/[id]/your-words`). Then "Where does
your blog live?" (Creator, `connectWebsite`) and "Post first?". Settled once
per browser (`cc-home-setup`). A /new-look browser also gets the new sign-in
(`src/components/signin/`), the same `SignInForm` with the new look's words.

## Getting around the app

Each place is reached from one spot. On a computer, Home and Approved sit in
the top bar (`src/components/NavTabs.tsx`, used by `AccountBar.tsx`), with
Feedback and the account menu (Settings, Teach me, Take the tour, Help,
Sign out). On a phone, Home and Approved move into the bar at the bottom,
left of the companion and the mic, with Type on the right. New shoot has one
home on every screen: the button on Home, where the shoots it makes show up
(saying "new shoot" works from anywhere). That bar
(`VoiceBar.tsx`, placed by `VoiceContext.tsx`) is voice first: it opens into
a text field only when you tap the keyboard button.

Your square is the microphone, with no mic drawn on it. While it listens only
your square changes: a soft glow in your color and sound waves inside it
(`wavesGlyph` in `src/lib/mark.ts` for drawn squares, `.cc-you-waves` in the
bar). Docked with the companion there's no outline; alone in Lively it gets a
thin ring. On your first few visits it breathes a glow and he says "Tap me to
talk" once (`src/lib/companion/micHint.ts`); after that it rests still. The
waves keep playing with Less motion. When he reads a line aloud only he bobs.

Anything said or typed there can drive the whole app. Quick, exact commands
("approve", "yes to the writing", a button's exact name) are handled at once
in the browser (`src/lib/commands.ts`, `pressButton.ts`). Everything else goes
to `src/lib/voiceAgent/`: `snapshot.ts` lists the page's controls with a short
ref each, `/api/voice/act` asks Claude what was meant given that page
(`agent.ts`), and `run.ts` carries the plan out, lighting up each control as
it taps it, following it to other pages, and asking for a spoken yes before
anything that deletes, signs out, publishes, sends or pays. The mic stops by
itself when you stop talking (`src/lib/voiceActivity.ts` learns the room's
noise first). Hands-free (`src/lib/handsFree.ts`, reopens the mic after each
command) and Always on ("Hey Companion", `src/lib/wakeWord.ts`) are hidden
for now: they only show in a build with `NEXT_PUBLIC_CC_ALWAYS_ON=on`.

Everywhere else you can speak instead of type (Teach me, a shoot's notes,
answers, feedback, setup's Talk to me) uses one component, `VoiceNote.tsx`,
with its recorder in `useSpeakInto.ts`. One tap on "Say it" and your square
(only your square, in every mode) jumps up out of the voice bar onto the
dashed pad (`src/lib/companion/visit.ts`; while `<html data-you-away>` is set
the bar draws him alone), listens there with the waves inside, stops at a
pause, and the words go straight into the field (or, with `review`, wait to
be checked first). With Less motion nothing flies: the pad itself turns into
your square with the waves.

Any other text box you'd fill with words gets a mic too (`FieldMic.tsx`,
mounted beside the bar in `VoiceContext.tsx`). Focus a caption, note, name or
search box and your square pops out of the bar and in where you tapped, and
its color washes from there into the box's own border
(`src/lib/companion/boxSplash.ts`; never a second outline). A small mic sits
inside the box's end, placed from the box's edges every frame and hidden when
something covers it. Tap the mic or press Alt+M to speak; the border swells
with your voice and the words go in at the cursor (`src/lib/fieldWords.ts`).
Leaving, the border drains into the mic and your square pops home. On phones
the bar, and Settings' floating save bar, step aside while you type
(`data-page-typing` on `<html>`).

Your square in the bar is also a quiet status light
(`components/YourSquareStatus.tsx`, fed by `src/lib/yourSquare.ts`): it glows
in your color, with the count on its corner, while something new waits for
your yes (until you've been to Home), fills from the bottom while photos are added, shows a check when
they're in or a change is saved, and dims while you're offline.

Which boxes count is `speakableField`: never emails, passwords, codes or
numbers, and never anything inside `[data-cc-plain]` (add that to opt a box out).

Everything he does for you is a job on his jobs board (`src/lib/companion/jobs.ts`,
shown by `components/companion/JobsBoard.tsx`). The voice agent's `run.ts`
starts a job per request and adds a task for each step: opening a page,
pressing, typing, choosing, and a step waiting for your yes (Yes and No on the
board work like saying them). While a job runs he becomes a small board above
the bar; tap it, say "what did you do", or pick "What I did" in the account
menu to open the full board, with "Done today" and Undo. Undo is a function
kept in memory, so it lasts until the page reloads; give `addTask` an `undo`
for any new step that can be reversed.

He also does whole jobs across your shoots, not just the page you're on. The
act route lists your shoots and which posts each has (`describeShoots` in
`plan.ts`), so a plan can hold `write`, `approve` and `week` steps on a shoot
by id. `run.ts` (`onShoot`) carries them out through the app's own API, so the
same plan limits and checks apply: it writes the story first if there isn't
one, never rewrites a post that's already written unless you said "rewrite"
or "again" (that spends credits), never writes over your edits, approves only
when you said "approve" (with Undo), and a new week plan can be undone too.

He also answers questions about your work ("when did I post the Lee
engagement?", "what did I shoot in October?"). `shootFacts()` in
`src/lib/voiceAgent/shootFacts.ts` tells him each shoot's posts, when it
was made, its own date and what went out from the Calendar; he answers in
his bubble from those facts only and opens the shoot it's about.

Tell him what to always make ("always make a carousel and a blog for
weddings") and he keeps it as a **standing ask** (`src/lib/standingAsks.ts`,
the `remember` step, saved in settings as `standing`, `/api/standing`).
Exports follow it (`kindsFor` in `exportDrafts.ts`), New shoot picks those
posts as you type a matching name, and Teach me lists each with Remove
(`StandingAsksCard.tsx`). Writing habits stay in Teach me's own list.

**Bulk edits** ("swap #weddingphotography for #elopement everywhere",
"shorten every caption this week") are the `swap` and `rewrite` steps.
`src/lib/bulkEditServer.ts` works out every change without saving (a swap is
plain text; a rewrite is one AI call for all the captions together),
`BulkReview.tsx` shows them as a before/after list to untick or keep, and
only the kept ones are saved, through the normal patch (an approved post
stays approved, and a change you edited meanwhile is skipped). Undo is on
the board. More than 20 changes at once and he asks you to narrow it down.

**New exports are handled start to finish.** When the Lightroom plugin
stops a session, or the Resolve script finishes sending a timeline, the
lightroom route answers and then, with `after()`, calls `draftExport()` in
`src/lib/exportDrafts.ts`. He moves the photo you marked best (a pick, then
the most stars) to the front as the cover, writes the story and then the
posts you usually make (what you asked for most on your last shoots, else a
social post and blog post; a TikTok script instead of the blog for
Resolve), and leaves them for your yes. While he writes, the shoot's
`autoDraft.state` is `"writing"`, so the shoot page waits for him instead of
writing them twice. Home then shows a "Ready for your yes" card
(`ReadyForYes.tsx`) with Approve all, or only Look first when a post holds
a name or number you never gave. Approve all goes on his jobs board with
Undo. The shared rules (which posts, the cover, when the card shows) are in
`src/lib/exportReady.ts`. It never approves or posts on its own, never
writes over a post that's there, and is off in Settings > Connections >
When an export arrives (`exportDrafts` in settings).

**The daily run-through.** Home's "Today" card (`DailyRunThrough.tsx`)
lists what needs you, most pressing first, each line one tap from doing it:
people asking to book, exports ready for your yes, planned posts ready to go
out, shoots to review, replies waiting, a day coming up with nothing planned
(only for someone who posts on at least three days in two weeks), and posts
he's writing now. On the first open of the day he says it in his bubble,
out loud with Read aloud on. The rules are in `src/lib/runThrough.ts`, made
from what Home already loads, so it costs no AI.

## What happens when a photographer makes a post

Following one shoot through the code is the quickest way to learn it.

Before the first shoot, a new photographer can take the quick start at
`/start` (`src/lib/quickStart.ts`): paste a few things they wrote, see a
caption in their voice, fix what's off, and say whether it sounds like them.

1. **A shoot is created.** From the browser, `src/components/NewShoot.tsx`
   posts to `src/app/api/projects/route.ts`, which calls `createShoot()` in
   `src/lib/newShoot.ts`. From Lightroom or Resolve, the plugin sends its
   editing session to `src/app/api/projects/[id]/lightroom/route.ts`. Either
   way the shoot is saved by `src/lib/store.ts`.
   A shoot can also **start from a client gallery link** (Pixieset,
   Pic-Time, ShootProof...; `GalleryStart.tsx`). `src/lib/galleryServer.ts`
   reads only the gallery's public title, like a link preview, and the
   photographer downloads the photos and adds them, as a ZIP or as the
   photos themselves (phones save them to the camera roll);
   `src/lib/zip.ts` opens a ZIP in the browser. Nothing is connected. `src/lib/gallery.ts` says why
   it works this way (none of these services offers an open API). The link
   is kept on the shoot (`gallery`) and never sent to the AI.
   A shoot can also be a **throwback** (`throwbackOf`, `src/lib/throwback.ts`):
   on a slow week Home offers past shoots to share again (`ThrowbackCard.tsx`,
   `/api/throwbacks`), and `src/lib/throwbackServer.ts` makes a new shoot
   from one, with its details, notes, credits, gallery link and "OK to
   post?" answer, and its never-posted photos first (`copyPhotos()` in
   `store.ts`). New shoot can mark a shoot from before the app as a
   throwback with the month it happened. The writer is told when it really
   was, so the post looks back. Shoots marked "Don't post" are never offered.
2. **Photos are added.** The browser shrinks each photo
   (`resizeImage()` in `src/lib/client.ts`) and uploads it to
   `src/app/api/projects/[id]/photos/route.ts`. When hosted, the untouched
   original goes straight from the browser to storage
   (`src/lib/uploads.ts`). A video also gets a copy every browser can play
   (H.264 MP4, at most 1080p), made on the server with ffmpeg by
   `src/lib/playableVideo.ts`; the previews play it through
   `src/components/PlayableVideo.tsx`. The original is never changed.
3. **Notes and details.** Typed or spoken notes go to the shoot. Spoken ones
   are transcribed by `src/lib/voice.ts` through a provider in
   `src/lib/transcription/`. `src/lib/suggestDetails.ts` offers facts found
   in the notes ("Venue: Rosewood Barn") as one-tap confirmed details.
   When the person posts to **Pinterest** or **Google Business Profile**
   (Creator; `PAID_PLATFORMS` in `lib/plans.ts`), the social post's request
   also asks for a pin (title and description) and a Google update; their
   words go in the post's per-platform captions, and the pin's title and
   link and the Google button in `pin` and `local` (`PlaceExtras.tsx`).

   **Vendor credits** (Creator) sit under the details (`CreditsSection.tsx`):
   who planned, did the flowers, hosted. `src/lib/credits.ts` adds them to
   the end of every post (@usernames on Instagram and Threads, names
   elsewhere, a "Vendors" list in the blog post) and up to three can be
   invited as Instagram collaborators. `src/lib/vendors.ts` remembers each
   vendor for the next shoot (`vendors.json`, `GET /api/vendors`).
   **OK to post?** (`OkToPostSection.tsx`, every plan) says what the client
   agreed to: yes, yes with limits (no children's faces, no names, don't say
   where, a note), or don't post. `src/lib/okToPost.ts` lists every place
   that respects it: the writer gets the limits, and a "Don't post" shoot
   gets no posts written. It is also never scheduled, put in a posting kit
   or a week plan, or used as a writing example, and setting it takes its
   waiting posts off the calendar.
4. **Drafts are written.** `generateDraft()` in `src/lib/service.ts` builds
   the request with `src/lib/prompts.ts`, adds the photographer's brand
   voice (`src/lib/brandVoice.ts`), a few examples of their own writing
   with names taken out (`src/lib/examples.ts`: posts they approved, and
   past posts read from their accounts and website by `src/lib/pastWork.ts`)
   and what was learned about them (`src/lib/learning.ts`), and sends it
   through an AI provider in
   `src/lib/ai/`. The "story" (`narrative`) is written first, then the posts
   from it.
   **Writing rules** (Settings > Writing, `WritingRulesSettings.tsx`, every
   plan) go last in the request so they win: how many emoji and hashtags,
   a call to action, a sign-off, and where you post. `src/lib/writingRules.ts`
   turns them into the request's WRITING RULES section (`writingRulesFor()`
   in `service.ts`, also used by `revise.ts` and the week planner) and the
   companion holds posted captions to them. They are saved with the app's
   settings (`settings.json`, `src/lib/settings.ts`) and apply only to your
   own voice, never a client voice's posts.
   A blog post also gets an **SEO pack** on a tap ("Found on Google",
   `SeoPack.tsx`): search title, description, web address ending, search
   phrase and a description (alt text) for each photo, written by
   `src/lib/seoServer.ts` and checked in plain words by `src/lib/seo.ts`.
5. **The draft is checked.** `src/lib/verify.ts` flags names and numbers the
   photographer never gave. In the browser, the companion reads the draft
   with `src/lib/companion/checks.ts` and `src/lib/companion/spell.ts` and
   shows what he found as tips.
6. **The photographer reviews.** Home lists every shoot waiting
   (`src/components/ShootQueue.tsx`; there is no separate Review page, and
   `/review` redirects to Home). Whether a shoot is waiting or done is worked
   out in `src/lib/stage.ts`: done means every post it asked for (`make`, or
   the social post and blog post) is written and approved. The shoot page
   (`src/app/projects/[id]/page.tsx`) shows `src/components/Workspace.tsx`,
   which holds the shoot's state and lays out the review desk from the
   pieces in `src/components/sections.tsx`. Previews come from
   `PostPreview.tsx`, `TikTokPreview.tsx` and `site/SitePreview.tsx`.
7. **Changes and approval.** "Change this" goes to `src/lib/revise.ts`,
   which rewrites only the parts that were turned down. Every yes, no and
   comment is logged by `src/lib/learning.ts`, and edits the photographer
   made become lessons (`src/lib/editLessons.ts`). Whether a new
   instruction means the same as, or contradicts, something already learned
   is decided by `src/lib/meaning.ts`. How well the companion knows
   someone's voice (`src/lib/voiceConfidence.ts`) decides how much it still
   asks: once it knows them, Home and Teach me stop inviting them to teach.
   A client can approve too, on a review link (Studio; `src/lib/review.ts`,
   `src/lib/reviewServer.ts`, the signed-out page `ClientReview.tsx`).
   Once they approve every post they're asked for **kind words**, and
   whether they may be quoted, then nudged to the photographer's Google
   review page (`googleReview` in settings, set in `ReviewLinkPanel.tsx`).
   Words they may be quoted in become a **quote post**, a new shoot with
   `testimonial` set, written around the quote word for word
   (`src/lib/testimonials.ts`, `src/lib/testimonialServer.ts`).
8. **Posting.** Approved posts are listed by `src/lib/approved.ts`. On a
   phone, `src/lib/shareToApp.ts` copies the caption and opens the share
   sheet with the photos cropped as previewed. On a computer, the
   photographer first picks where it's going (an Instagram post or story,
   TikTok, X and so on; `src/lib/postTo.ts`), and the QR code opens the
   phone's post kit on that app, with the store link if it isn't installed.

## The companion

The character is browser-only code in `src/lib/companion/` (logic and
drawing) and `src/components/companion/` (what puts him on the page). He has
three modes, chosen in Settings:

- **Lively**: he flies freely around the screen. The motion engine is
  `src/lib/companion/lively.ts`, his pet-like quirks and shapes are in
  `pet.ts` and `shapes/`, and his mood glow is in `mood.ts`. With Free
  spirit on, `spirit.ts` lets him pick a new favorite color every few
  minutes; the app's accent colors (not text or backgrounds) follow it.
  His longer feelings (grumpy, hurt, fond, proud, playful) are in
  `feelings.ts`: they build up from what happens to him, fade over minutes,
  last across reloads, and show on his face, in how he moves and, with Free
  spirit on, in his colors. Which eyes he wears for each mood (happy arcs,
  hearts, tears, a glare...) and when his brows come out (only for a real
  change of mood) is decided and drawn in `eyes.ts`, shared by Lively and
  the bar.
  A **theme** (Settings, Companion) bundles a mode, personality, Free
  spirit and both colors under a name; starter themes and the ones you save
  are in `themes.ts`.
- **Calm**: he stays in the voice bar at the bottom and reacts in place
  (`src/components/companion/BarCompanion.tsx`).
- **Quiet**: just the icon, eyes closed.

Any part of the app talks to him through a small set of calls in
`src/lib/companion/store.ts` (`companionReact`, `companionSay`, and so on),
and hands him things to point out with `setTips()` in
`src/lib/companion/tips.ts`. The rule throughout: his mood changes how he
moves, never how well or how fast he helps.

The tour is his too, told like a short film. It is a plain page of its
own, `public/tour/index.html`, with pictures of every page beside it
(`public/tour/img` for light, `public/tour/img-dark` for dark).
`src/components/Walkthrough.tsx` lays it over the app in a frame and passes
it, in the address, the app's look (light or dark), your square's and his
colors, his name, Less motion and the iPhone's safe-area insets; the tour
never changes a setting. Each page stands as a big screen in a soft world;
he flies from one to the next and you move on by tapping the real buttons
(your bar, "New shoot", "You" > "Settings"), so you learn the path. The
step count opens "Jump to a part"; Skip goes to "Where things are". The
frame tells the app "close" (Close at the end) or "first-shoot" ("Make my
first shoot": the real New shoot opens underneath with its first-shoot
hints, `lib/companion/firstShoot.ts`, and the film fades away to reveal it).
The tour fits any screen: short screens (a phone browser with its toolbars) get tighter words so the page keeps its room, and a short wide screen (a phone on its side) puts his words in a column on the right (`short` and `side` in its `layout()`). Only this site may frame `/tour` (`securityHeaders(..., true)` in
`next.config.ts`). When a page changes a lot, retake its pictures (the
capture script is kept with the project's tour files, not in the repo).

Posting from a computer: the Post to Instagram button (`PostToApp.tsx`,
given the shoot) shows a QR code for that app. The phone's camera opens the
shoot's post kit (`/kit`), where the same button opens the share sheet.
"Post from this computer instead" saves the files and opens the site.

Whenever he talks about a spot (a tour stop, or something he noticed), where
he hovers and where his bubble goes come from `placeGuide()` in
`src/lib/companion/beside.ts`, in every mode: he sits right next to the
spot and never on it, the bubble sits right beside him and never over him,
and the whole bubble always stays on screen between the bars.

## Where data is kept

Everything goes through the `Storage` interface in `src/lib/storage.ts`,
which names each piece of data by a key such as `projects/<id>.json`.

- **Local:** each key is a file in the `data/` folder.
- **Hosted:** each key is a row or file in Supabase, scoped to the signed-in
  person (`src/lib/supabaseStorage.ts`). Row-level security in the database
  stops one account reading another's data even if the app had a bug.

Small personal settings (the companion's mode, colors, theme) live in the
browser's `localStorage` under keys that start with `cc-`, and are copied to
the person's account by `src/lib/prefsSync.ts` so every device matches.

Accessibility settings (Settings > Accessibility) are in `src/lib/access.ts`:
Text size sets `--ts` on `<html>`, and every font size is written as "N px
times `--ts`" (the `fs-N` classes, like `fs-13`, and the font sizes in
`globals.css`), so write new text sizes that way, never as `text-[13px]`.
Ask `reduceMotion()` (not the browser) before animating: it also honors the
Less motion setting. `ReadAloud.tsx` speaks his bubbles, tips and the tour
when Read aloud is on. The settings that change how the page is drawn (More
contrast, Color-blind safe, Easier to read font, Roomier spacing, Bigger
buttons, Bold focus) are attributes on `<html>` (`PAINTED` in access.ts,
styled near the top of `globals.css`), so new screens get them for free as
long as they use the color tokens. Ask `singleKeys()` before adding a
one-letter shortcut and `videosPlayThemselves()` before starting a video.

Settings is split into side-by-side sections (You, Companion, Look,
Accessibility, Connections, App) by `src/components/SideSections.tsx`:
tabs, arrow keys and swipes all move between them, and the address keeps
the one showing (`/settings#accessibility`). One swipe moves exactly one
section and lands lined up (`src/components/sideSwipe.ts`; the browser
never scrolls the strip itself). The guided tour taps a section's tab
open when the spot it wants is in another section.

Someone new is sent to the setup (`/setup`, `src/components/SetupFlow.tsx`)
before the tour; `src/lib/setup.ts` remembers it was done or skipped.

## Security, in one place

- **Sign-in** (hosted only): email links, no passwords (`src/lib/auth.ts`,
  `src/app/api/auth/`). The Lightroom and Resolve tools sign in with an
  emailed code (`src/lib/pluginAuth.ts`, `src/app/api/plugin/`).
- **Who may call the API:** every route is wrapped in `handle()` from
  `src/lib/http.ts`. It refuses requests sent by other websites and, locally,
  from anything but this computer. When hosted it also requires a signed-in
  person and gives the route only that person's storage.
- **What pages may load:** `src/lib/securityHeaders.ts`.
- **Fetching other websites** (to match a blog's look) refuses private
  network addresses: `src/lib/site/fetchSite.ts`.
- **AI limits** per person when hosted: `src/lib/usage.ts`.
- **Keys** are read only on the server and never sent to the browser.

## Words the code uses

The code grew from an earlier, wedding-only version, so some names inside
the code differ from what the screen says. This table maps them.

| In the code | On screen / meaning |
| --- | --- |
| `Project` | A **shoot**: one job's photos, notes and drafts. |
| `Creator` | The person whose voice is learned. Locally the default one is `"studio"`. |
| `narrative` | The **story** of the shoot, written first. Every post is written from it. |
| `carousel` | The **social post** (Instagram, Facebook, X and so on): a cover, the photos in order, and the caption. |
| `blog` | The blog post. |
| `reel` | The **TikTok**: a 9:16 script of beats (hook, setup, twist, payoff...). `src/lib/beats.ts` describes each beat. |
| `DraftKind` / `OutputKind` | Which draft: all four kinds / the three the photographer can ask for (not the story). |
| Confirmed detail | A fact the photographer confirmed. Only these may be stated as fact in a draft. |
| Context / note | The photographer's own words about the shoot, typed (`manual`) or spoken (`voice`). |
| Preference / lesson | A **habit**: something learned about the photographer's style ("no emojis"), or one they added themselves. |
| Brand voice / `/api/studio` | **How you sound**: the profile written from posts the photographer pasted in (`VoiceSample`). Shown on **Teach me** (`/learning`, `src/components/TeachMe.tsx`). `/studio` only redirects there. |
| Said sample | Something the photographer said or typed into **Talk to me**. Kept as a sample of how they sound. |
| Past work | Posts and blog posts the person already published, read once when they connect an account (`fetchEarlierPosts` in `lib/social/providers/`) or their website (its feed, `lib/site/feed.ts`). Kept per creator in `creators/<id>/past-work.json` (`lib/pastWork.ts`), only for their own voice; it writes their "How you sound" profile if they have none and supplies examples. Disconnecting an account forgets its posts. |
| Examples | A few pieces of the person's own writing sent with each social post or blog post request, names and years replaced by `[name]` and `[year]` (`lib/examples.ts`). Never from a client's voice, the tour's sample, or a shoot marked not OK to post. |
| Talk notes | What the companion heard about how someone talks, learned from the questions in `/setup` and **Teach me** > How you talk (`TalkToMe.tsx`, `lib/talkQuestions.ts`, `lib/talkVoice.ts`, `/api/creators/[id]/voice/talk`). One editable note per line, stored as `learning.talk`; every draft is written with them (`buildSaidSection`). Only the words are kept, never the recording. |
| Resting tone | A tone the photographer passed on; on screen it is **on hold** for a few shoots. |
| Tone | A style the companion offers to try on a draft ("warmer", "punchier"). `src/lib/tones.ts`. |
| Tip | One thing the companion noticed, with its fix. |
| Kit / post kit | Everything a phone needs to post a shoot, reached by a QR code. `src/lib/kit.ts`. |
| Look | The person's colors, the companion's name and personality, and the app's theme. `src/lib/look.ts`. |
| Prefs | Settings kept in the person's account so all their devices match. `src/lib/prefs.ts`. |
| Lively / Calm / Quiet | The companion's three modes (see above). |
| Free spirit | A setting that lets the companion change shape and color on his own. |
| Hosted | Running at creative-companion.app with accounts (`CC_STORAGE=supabase`), as opposed to local. |
| "Prototype v40" (in comments) | The design prototype the redesign was ported from. Version numbers point to where a behavior came from. |

## Conventions

- **Every file starts with a short comment** saying what it is for. Start
  there when opening a file.
- **"Pure"** in a comment means the file has no side effects (no network, no
  storage, no screen), so it runs in both the browser and the server and is
  easy to test.
- **"Server only"** means the file must never be imported by a browser
  component, usually because it reads a secret key.
- **Nothing on screen changes in a blink.** Anything that appears, leaves,
  or switches (a step, a panel, a question that a choice adds, a line of
  text that a choice rewrites) gets a short, calm transition, and the old
  content is fully gone before the new one shows. Reuse what is there:
  `<PaneSwap>` (`src/components/PaneSwap.tsx`) for anything that swaps and
  can be taller than the screen (a draft, a post preview, a setup step with
  `turn`); the view-transition classes in `globals.css` with React's
  `<ViewTransition>` only for small parts (`cc-pane` for a part that swaps,
  `cc-glide` for what moves to make room, `cc-hop` for what would otherwise
  slide across new content); or the small classes `cc-rise`/`cc-sink`,
  `cc-appear`, `cc-pop-in`. Never give a whole page or a long panel a view
  transition: iPhone Safari can't picture something that tall and leaves the
  old one sitting under the new one. Page changes animate the window's own
  picture instead (`PageMotion.tsx`). Animate only
  `transform` and `opacity` so it stays smooth on phones. Less motion and
  the device's reduced motion turn movement off, never the change itself:
  nothing slides, flies or bounces, but what comes and goes still fades
  quickly (`--less-fade`, 150 ms; the rules are at the end of `globals.css`,
  add a new entrance or exit class to their lists). Script-driven motion
  checks `reduceMotion()` (`src/lib/access.ts`) and waits `LESS_FADE_MS`
  before removing what's leaving. `src/components/SetupFlow.tsx` is a short
  example of all of this.
- **Nobody sees a feature before it works end to end.** If a feature
  needs any step outside the code (a migration, a key on Vercel, a
  platform's approval, a new plugin sent out), it stays completely hidden
  until a real check says that step is done: no button, menu item, plan
  line or "coming soon". Register it in `src/lib/readinessServer.ts`, hide
  it with `useFeature()` (`src/lib/useFeatures.ts`), and refuse it on the
  server with `featureOn()`. The admin board's Setup section then lists it
  with the step that turns it on. See `docs/feature-readiness.md`.
- `@/` in an import means `src/`.
- **Branches and previews.** Only merges to `main` deploy. Run
  `npm run check` before merging; the **Checks** workflow runs the same on
  each pull request. Start a branch name with `preview/` only when someone
  wants to try the change on a preview site first: each such push uses one
  of the day's limited deploys. See "What deploys" in `docs/deployment.md`.
- **Pinning something to the bottom of the screen** (a bar, a sheet, a
  toast): use `bottom: var(--cc-below-screen)` (Tailwind
  `bottom-[var(--cc-below-screen)]`), never `bottom: 0`. In the installed
  iPhone app, iOS can lay the page out taller than the screen, and
  `bottom: 0` then lands under the glass where nobody can tap it.
  `globals.css` and `src/lib/screenBottom.ts` explain how it's measured;
  `tests/bar-on-screen.test.ts` fails if a new one uses `bottom: 0`.
- Errors that are safe to show the person are thrown as `AppError`
  (`src/lib/errors.ts`). Anything else is logged and shown as a generic
  error.
- This uses a newer Next.js than most guides describe. Read
  `node_modules/next/dist/docs/` before changing how routes or pages work.
- **Icons** come from `src/components/icons.tsx`, drawn for this app (no
  icon package, so no license to follow). Draw a new one there in the same
  style: 24px grid, 1.75px round outline, soft corners, and where it fits one
  small solid square (`<Idea>`). Every icon has the class `cc-icon`, which is
  how Bigger buttons grows it (`--cc-icon-scale` in `globals.css`).
- **Platform logos** (Instagram, Facebook and the rest) only go through
  `BrandMark` in `src/components/platformIcons.tsx`. It follows each
  platform's brand rules (`BRAND_RULES`): allowed colors only, never below
  the platform's smallest size (Instagram 29px, LinkedIn 21px, others 16px),
  and clear space beside words. Never recolor, fade or animate a logo, and
  never draw a letter in a box in place of one.
