# App map: what each part does, and where to look when it breaks

Start here if you don't write code. It says what each part of the app does,
which file to open, and what else stops working when that part breaks. The
longer explanation is in [how-the-code-works.md](how-the-code-works.md).

`tests/app-map.test.ts` fails if a file named here is moved or deleted, or if
a page or a group of routes is missing from the list, so this page can't
quietly go out of date.

## Something is broken

**Try this first.** Reload the page, then try it on another device. If it's
broken there too, ask what changed: open the merged pull requests on GitHub
and look at the newest. If the trouble began right after one, undo it (below)
and look for the cause afterward.

**Then find where to look:**

| What you notice | Look here first | What it depends on |
| --- | --- | --- |
| The whole site is down | The status pages of Vercel and Supabase, then the change that went live last: put the version before it back ("Undoing a change" below). A red deployment in Vercel never went live, so it isn't the cause | Vercel, then Supabase |
| Nobody can sign in | `src/components/SignInForm.tsx`, `src/app/api/auth/`, `src/app/auth/` (coming back from the email or Google), `src/proxy.ts` (chooses between the front page, sign-in and Home) | Supabase, and the email sender set up there |
| Shoots don't load or save | `src/lib/store.ts`, `src/lib/supabaseStorage.ts` | Supabase |
| Photos won't add | `src/components/NewShoot.tsx` (a new shoot), `src/components/sections.tsx` (an open one), `src/lib/client.ts` (makes them smaller), `src/app/api/projects/[id]/photos/route.ts` (receives them), `addPhoto` in `src/lib/store.ts` (saves them) | Supabase storage |
| Videos won't add or play | `src/lib/uploads.ts`, `src/lib/videoProcess.ts`, `src/lib/playableVideo.ts` | Supabase storage, and its file size limit |
| Posts aren't written | `src/lib/service.ts` (asks for a draft), `src/lib/ai/anthropic.ts` (talks to Claude) | The Anthropic key and its credit, and the daily limits in `src/lib/usage.ts` |
| Posts are written but sound wrong | `src/lib/prompts.ts` (what Claude is told), `src/lib/learning.ts` (what it learned) | Teach me |
| Talking to the app does nothing | `src/components/VoiceBar.tsx`, `src/lib/voice.ts` | Microphone permission, and the ElevenLabs key |
| It hears you but does the wrong thing | `src/lib/commands.ts` (short commands), `src/lib/voiceAgent/` (everything else) | Claude |
| Companion looks or moves wrong | `src/lib/companion/lively.ts` (flying), `src/components/companion/BarCompanion.tsx` (in the bar) | Nothing: it runs in the browser |
| A planned post didn't go out | `src/lib/social/publishServer.ts`, `src/app/api/publish/` | The every-minute job in `vercel.json`, and that account still being connected |
| A plan or payment is wrong | `src/lib/plans.ts` (what each plan has), `src/lib/billing/` | Stripe |
| The first-time tour is stuck or wrong | `src/components/Walkthrough.tsx` | Nothing: it runs in the browser |
| Only the iPhone app is wrong | `ios-shell/`, `capacitor.config.ts`: it shows the live site, so check the site in Safari first | The live site |
| Colors, spacing or fonts are off everywhere | `src/app/globals.css` | Nothing |
| A button or page is missing | [feature-readiness.md](feature-readiness.md): it may be hidden until a setup step is done | The Setup section at `/admin` |

**Finding the exact error:** Vercel, your project, **Logs**, search for
`[server error]`. The line names the door that failed and a short code, such
as `AI_BUSY` when Claude is overloaded. Paste that line to Claude with what
you were doing. If there is no such line, copy the
message on the screen and any red line in Logs from that time, and give Claude
both, with the page, the device and what you tapped. (Reaching the day's limit
for AI writing, for example, shows on the screen but isn't an error.)

## Undoing a change

**The fast way, about a minute.** On Vercel, open the project. On the
Production Deployment tile press **Instant Rollback**, pick the version from
before the trouble (**Choose another deployment** shows older ones), then **Continue** and **Confirm Rollback**. From then on
**nothing you merge goes live** until you turn that back on. Once the fix is
merged, wait until its own deployment says **Ready**. Then press **Manage** on
the same tile, pick that deployment (not the broken one), press **Confirm**, and
open the site to check.

**The lasting way.** Every change has its own pull request on GitHub. Open the
one that caused it and press **Revert**, then **Create pull request**. The new
pull request takes the change back out. Wait for its checks, then merge it, and the site is
back in a few minutes (after a rollback, also do the **Manage** step above).
When changes build on each other, undo the newest first. If GitHub says it
can't revert one, ask Claude to do it.

Database changes (`supabase/migrations/`) don't come back out either way.

## How the parts connect

```
What you see and tap        src/app/ (one folder per page) and src/components/
        |  asks for something, over the internet
        v
The doors into the server   src/app/api/ (one folder per door)
        |  every door first checks who is asking: src/lib/http.ts
        v
The rules of the app        src/lib/ (what a draft needs, what a plan allows...)
        |
        +--> your data      src/lib/store.ts, then src/lib/storage.ts
        |                   (Supabase on the live site, a folder on a computer)
        +--> outside help   Claude writes (src/lib/ai/), ElevenLabs hears and
                            speaks, Stripe takes payments, Instagram and the rest
```

Trouble travels upward. If Supabase is down, nothing loads anywhere. If one
page has a mistake, only that page breaks.

## Every page

| Address | What it's for | Starts in |
| --- | --- | --- |
| `/` | Home | `src/app/page.tsx` |
| `/new` | Make a new shoot | `src/components/NewShoot.tsx` |
| `/projects/...` | One shoot: its photos, notes and posts | `src/components/Workspace.tsx` |
| `/shoots` | All shoots, approved posts and the calendar | `src/components/ShootsView.tsx` |
| `/learning` | Teach me | `src/components/TeachMe.tsx` |
| `/results` | How your posts are doing | `src/components/ResultsView.tsx` |
| `/report` | The monthly report | `src/components/MonthlyReportView.tsx` |
| `/replies` | Comments and messages, with drafted answers | `src/components/ReplyInbox.tsx` |
| `/settings` | Settings | `src/components/SettingsView.tsx` |
| `/plan` | Plans and payment | `src/components/PlanSection.tsx` |
| `/you` | Your account, on a phone | `src/components/YouView.tsx` |
| `/setup` and `/start` | First-time setup, and a quick try-out | `src/components/SetupFlow.tsx`, `src/components/QuickStart.tsx` |
| `/kit` | What a phone opens from the QR code to post | `src/components/PostKitView.tsx` |
| `/approve` | Where a client approves posts, without an account | `src/components/ClientReview.tsx` |
| `/sign-in` | Signing in | `src/components/SignInForm.tsx` |
| `/welcome` | The public front page | `src/components/landing/Landing.tsx` |
| `/privacy` | The privacy page | `src/app/privacy/page.tsx` |
| `/admin` | Your own board: people, costs, feedback, setup | `src/components/admin/` |
| `/new-home` | The new Home being tried out | `src/components/home/NewHome.tsx` |
| `/back-to-app` | "Tap Done" after paying, in the iPhone app | `src/app/back-to-app/page.tsx` |
| `/insights` and `/review` | Old addresses that send you on | `src/app/insights/page.tsx`, `src/app/review/page.tsx` |

## Every door into the server

Each one is a folder in `src/app/api/`. You have to be
signed in to use them, except the few made for others: `review` (a client's
private link), `waitlist`, `access`, `auth` and `plugin` (joining and signing
in), `site-visit` (counts visits), and the parts of `billing`, `publish` and
`admin` that Stripe, the database and a timer call.

| Doors | What they do | The rules they use |
| --- | --- | --- |
| `projects`, `shoots`, `throwbacks`, `gallery` | Make, change and list shoots | `src/lib/store.ts`, `src/lib/newShoot.ts` |
| `uploads` (only when the app runs on a computer; the live site sends files straight to Supabase), `transcribe`, `voice`, `speak`, `companion` | Files, hearing and talking, and shapes Companion draws | `src/lib/uploads.ts`, `src/lib/voice.ts`, `src/lib/voices.ts` |
| `creators`, `studio`, `standing`, `quickstart`, `vendors` | What it learned about how you write and who you work with | `src/lib/learning.ts`, `src/lib/brandVoice.ts` |
| `approved`, `bulk`, `schedule`, `publish`, `social`, `push` | Approved posts, the calendar and posting | `src/lib/approved.ts`, `src/lib/social/` |
| `replies`, `results`, `report` | What came back after posting | `src/lib/social/`, `src/lib/monthlyReport.ts` |
| `review` | The client's approval page | `src/lib/reviewServer.ts` |
| `site` | Matching your website's look | `src/lib/site/` |
| `settings`, `prefs`, `features`, `status` | Settings, and what is switched on | `src/lib/settings.ts`, `src/lib/readinessServer.ts` |
| `auth`, `access`, `plugin` | Signing in, joining, and the Lightroom and Resolve tools | `src/lib/auth.ts`, `src/lib/pluginAuth.ts` |
| `billing` | Plans and payment | `src/lib/billing/` |
| `admin`, `analytics`, `insights`, `site-visit` | Your own board and its counts | `src/lib/admin/`, `src/lib/analytics.ts` |
| `feedback`, `waitlist`, `tester-request` | Messages from people | `src/lib/feedback.ts`, `src/lib/joining.ts` |
