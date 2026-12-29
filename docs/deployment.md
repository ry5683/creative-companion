# Deploying the hosted version (Stage B)

This is the full list of what to set up before the first trial user. Items
marked **(approval)** cost money, change a live service or publish
something, so they wait for the founder's go-ahead. No secret values belong
in this file.

## 1. Accounts and services

| Service | What for | Plan |
| --- | --- | --- |
| Vercel | Runs the app | Pro, about $20/month, since 2026-12-08. (The free Hobby plan is for non-commercial use only.) |
| Supabase | Accounts, database, photos | Free tier to start. |
| Anthropic | Drafting | A **separate "Hosted" workspace** with its own monthly spend limit and its own key (approval). |
| ElevenLabs | Voice-note transcription | An account with enough speech-to-text quota (approval). |
| Email sender (SMTP) | Sign-in emails | Required (approval), see section 3. |

## 2. Database

The first two migrations in `supabase/migrations/` are applied to the
project and were verified live on 2026-11-23/24:

- `20261124000000_hosted_storage.sql`: documents table, private photos
  bucket, row-level security.
- `20261124120000_ai_usage.sql`: AI usage ledger and limits.

- `20261127000000_post_kits.sql`: private `kits` bucket for the phone
  post kit.
- `20261205000000_originals_and_account.sql` (**to apply**): lets the
  photos bucket keep untouched originals (HEIC/HEIF, DNG, MOV/MP4 as well as
  JPEG/PNG/WebP) with no size of its own, so the project's upload limit
  decides, and creates the `kits` bucket if it was never applied. Safe to
  run twice. Paste it into the SQL editor
  (https://supabase.com/dashboard/project/_/sql/new) and run it; the last
  comment in the file says how to check it.

- `20261212000000_every_video_type.sql` (**to apply**): lets the photos
  bucket keep every video type the app takes (M4V, WebM, MKV, AVI, MTS,
  MXF, 3GP and more, not only MOV/MP4). Until it runs, those videos are
  still added to the shoot, but their originals are refused by storage.

Videos are made playable in every browser on the server with ffmpeg
(`src/lib/playableVideo.ts`). Vercel has no ffmpeg, so the app brings its
own: the `ffmpeg-static` package downloads it when dependencies install,
and `next.config.ts` puts it in the two video routes. Nothing to set up. A
conversion must finish inside Vercel's 5-minute limit (Hobby). On one
Hobby CPU that is about two minutes of 4K HDR iPhone video, and several
minutes of 1080p; a longer clip gets no copy, and the preview offers its
original to download instead.

Originals go from the browser straight to Supabase, so their size is
limited by **Storage → Settings → Upload file size limit**
(https://supabase.com/dashboard/project/_/storage/settings), not by Vercel.
On the Free plan that is at most 50 MB per file and 1 GB in all; on Pro it
can be raised well past RAW and video sizes. A file over the limit is still
added to the shoot; only its original is skipped, and the app says so.

- `20261206000000_public_site.sql` (**to apply**): the server key
  check that client review links, plans, publishing and Insights rely on,
  plus the landing page's early-access list (and the limits of a demo that
  has since been removed). Then set the key: choose one with `openssl rand -hex 32`, put
  it in Vercel as `CC_DEMO_KEY`, and run
  `update public.public_limits set key_hash = encode(sha256(convert_to('<the key>', 'UTF8')), 'hex');`.
  Then redeploy in Vercel (Deployments, the latest one, Redeploy): a new
  variable only reaches the site after a deploy. Until all of this is done client
  review links can't be made and "Get early access" on the landing page
  says sign-ups aren't open. When sharing for review fails, the founder
  (CC_FOUNDER_EMAIL) is told which part is missing. Who asked for early access, and letting them in, is now on the admin
  board's Invites section (docs/admin-board.md, "Invites").

- `20261206120000_funnel.sql` (**to apply**, after the one above): the
  founder's Insights numbers (now the Usage section of `/admin`). Uses the same `CC_DEMO_KEY`.
  Only counts are kept: daily website visitors per step, and signed-in
  events with at most one number, deleted with the account.

- `20261207000000_plans.sql` (**to apply**, after the two above): the
  Free, Creator and Studio plans, the 14-day trial, shoots a month and each
  plan's AI allowance. Stripe setup is in
  [plans-and-billing.md](plans-and-billing.md).

- `20261208000000_review_links.sql` (**to apply**, after the plans one):
  Studio's client review links. Uses the same `CC_DEMO_KEY` for the
  client's signed-out page. Deleted with the account.

- `20261210000000_publishing.sql` (**to apply**, after the plans,
  testers and public site ones): Studio's connected accounts and the
  Calendar of posts that go out on their own. Also needs `CC_SOCIAL_KEY`,
  `CRON_SECRET` and the every-minute job: see
  [publishing.md](publishing.md).

- `20261215000000_admin_board.sql` (**to apply**, after the testers one):
  the founder's admin board (`/admin`) and its feedback inbox. Afterward,
  sign in once and run `select public.make_admin('you@example.com');`.
  See [admin-board.md](admin-board.md).

- `20261216000000_invites.sql` (**to apply**, after the admin board one):
  access requests, invite codes and tester requests on the admin board.
  One-tap Approve also needs `SUPABASE_SECRET_KEY` in Vercel. See
  [admin-board.md](admin-board.md), "Invites".

- `20261217000000_audit.sql` (**to apply**, after the invites one):
  security alerts. Triggers on plans, admins, allowances and Supabase's
  `auth.users` and `auth.identities` (Supabase still allows triggers
  there). See [admin-board.md](admin-board.md), "Security".

- `20261219000000_testimonials.sql` (**to apply**, after the review links
  one): lets a client leave kind words after approving on a review link.
  Until it runs, the client's "Send" on kind words says it isn't
  switched on yet; approving still works.

- `20261220000000_site_ai_limit.sql` (**to apply**): lowers the site-wide
  daily AI ceiling from 400 to 150 requests while the founding
  photographers test (about $30 on a worst-case day). Changes one row of
  `ai_limits` and nothing else.

To change a plan's AI allowance later, run this in the SQL editor:
`update public.plan_limits set ai_calls_per_day = 60 where plan = 'creator';`
The site-wide ceiling is `update public.ai_limits set calls_per_day_total = 2000;`.

## 3. Supabase settings (approval)

In the Supabase dashboard for the project:

1. **Authentication → Sign In / Providers:** turn **off** "Allow new users
   to sign up". Accounts are invite-only (`npm run accounts -- add`). If
   this stays on, Supabase's own sign-up endpoint can still create
   accounts, even though the app never does.
2. **Authentication → URL Configuration:**
   - Site URL: `https://<your domain>`
   - Redirect URLs: add `https://<your domain>/auth/confirm`
     (and `https://<your domain>/auth/callback` for Sign in with Apple or
     Google: see [sign-in-options.md](sign-in-options.md))
3. **Authentication → SMTP (custom SMTP):** required. Supabase's built-in
   email only delivers to members of your Supabase organisation, at about 2
   emails an hour, so trial users would never receive their link.
   - Recommended: a transactional email service with a free tier (for
     example Resend), sending from a domain you control. The sender needs
     DNS records on that domain.
   - Then check **Authentication → Rate Limits**.
4. **Authentication → Email Templates** (recommended): put the app's own
   emails live with `npm run emails:push` (see
   `docs/email-templates/README.md`). They match the app's look, and their
   links work in any browser: the default link only works in the browser
   that asked for it, and photographers often open email on their phone.
   The app accepts both link styles.
5. Free-tier projects are **paused after a period of inactivity**. Check
   the dashboard if the app stops responding after a quiet spell.

## 4. Vercel project (approval)

Import the GitHub repository into Vercel and deploy `main` as production.

Environment variables (Production only):

| Variable | Value |
| --- | --- |
| `CC_STORAGE` | `supabase` |
| `NEXT_PUBLIC_SUPABASE_URL` | the project URL |
| `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` | the publishable key (`sb_publishable_…`) |
| `ANTHROPIC_API_KEY` | the **Hosted workspace** key |
| `CC_CLOUD_TRANSCRIPTION` | `on` |
| `ELEVENLABS_API_KEY` | the ElevenLabs key |
| `CC_ALLOWED_HOSTS` | the production domain, e.g. `creative-companion.vercel.app` (comma-separate a custom domain too) |
| `CC_SITE_URL` | `https://<your domain>` |
| `CC_SIGN_IN_WITH`, `CC_PASSKEYS` | optional: `apple,google` and `on` once each is set up ([sign-in-options.md](sign-in-options.md)) |
| `RESEND_API_KEY` | a Resend key with **Sending access** only, for feedback and error alerts (optional: without the three email settings nothing is sent) |
| `CC_EMAIL_FROM` | the sender on the domain verified in Resend, e.g. `Creative Companion <app@your-domain>` |
| `CC_PUSH_PUBLIC_KEY`, `CC_PUSH_PRIVATE_KEY` | from `npx web-push generate-vapid-keys`, for notifications when a planned post is ready (optional: without them, only the email goes out; see docs/publishing.md) |
| `CC_FOUNDER_EMAIL` | where testers' feedback and server error alerts go |
| `CC_DEMO_KEY` | a long random string (`openssl rand -hex 32`) whose hash is set in the database (section 2). Client review links, plans, publishing, Insights and the landing page's early access use it to prove they are the server |
| `STRIPE_SECRET_KEY` | a Stripe restricted key (`rk_...`) for plans and billing ([plans-and-billing.md](plans-and-billing.md)). Optional: without it plans still apply but can't be bought |
| `STRIPE_WEBHOOK_SECRET` | the signing secret of the Stripe webhook (`whsec_...`) |
| `CC_SOCIAL_KEY` | a long random string (`openssl rand -hex 32`) that seals connected social accounts' sign-ins. Never change it once people have connected ([publishing.md](publishing.md)) |
| `CRON_SECRET` | a long random string Vercel's every-minute job (`vercel.json`) sends; the older name `CC_CRON_SECRET` also works ([publishing.md](publishing.md)) |
| `INSTAGRAM_APP_ID`, `INSTAGRAM_APP_SECRET`, `FACEBOOK_APP_ID`, `FACEBOOK_APP_SECRET`, `THREADS_APP_ID`, `THREADS_APP_SECRET`, `LINKEDIN_CLIENT_ID`, `LINKEDIN_CLIENT_SECRET`, `X_CLIENT_ID`, `X_CLIENT_SECRET` | optional, one pair per platform people can connect ([publishing.md](publishing.md)). A platform without its pair shows "Not available yet" |
| `ELEVENLABS_TTS_API_KEY` | optional: an ElevenLabs key with **Text to Speech** access only, for the companion's spoken replies. Without it the browser's own voice is used |
| `ELEVENLABS_VOICE_HER_BRIGHT`, `ELEVENLABS_VOICE_FUN_PIXEL`, … | optional: swap one of the companion's voices (the list is in `src/lib/voices.ts`; the name is the voice's key in capitals, dashes as underscores) for another ElevenLabs voice id. The voices are ElevenLabs Voice Library voices, which need a paid ElevenLabs plan through the API; on the free plan the browser's voice is used |

| `SUPABASE_SECRET_KEY` | optional: the secret key (`sb_secret_…`), only so Settings > Export from > Connect can sign the Lightroom plugin or Resolve script in without an email. Read in `src/lib/connectServer.ts` alone, only after a one-time code is used up. Without it, people sign the plugin in with an emailed code. Needs `supabase/migrations/20261214000000_connect_codes.sql` and `CC_DEMO_KEY` |
| `CC_PLUGIN_CONNECT` | optional: `on` once people have Lightroom plugin 1.1 and the new Resolve script, so Settings offers connecting with a one-time code. Until then (and until the secret key and `connect_codes` migration are there) the button stays hidden ([feature-readiness.md](feature-readiness.md)) |

Do **not** set these on Vercel:
- `CC_TESTING_TOOLS`, `AI_PROVIDER`, `TRANSCRIPTION_PROVIDER`,
  `CC_DATA_DIR`, `CC_SOCIAL`.

Keep Vercel's Deployment Protection on for preview deployments.

Turn on **Skew Protection** (Pro): Settings, Advanced, Skew Protection,
then redeploy the latest production deployment. A page that was open
during a deploy then keeps loading its own version's scripts instead of
breaking on the new ones.

### What deploys

Only `main` deploys on its own. Every merge to `main` builds and goes live as
production. Pull requests get **no** preview site by default. On the free
Hobby plan a preview for every pull request, on top of every merge, used up
the day's deploys on 2026-12-08; on Pro it would still spend build minutes
and the included usage on sites nobody opens. The
rule is in `vercel.json` (`git.deploymentEnabled`): `"**": false` turns
automatic deploys off for every branch, then `main` and any branch whose
name starts with `preview/` turn them back on. When a branch matches more
than one rule, Vercel deploys if any of them says `true`.

**To get a preview site for a pull request** (for example a big redesign
you want to try before it goes live), name its branch `preview/<something>`,
such as `preview/new-home`. Every push to that branch then gets its own
temporary site, linked from the pull request. An open pull request can be
switched over by renaming its branch on GitHub (the branch list, the pencil
next to the branch); the pull request follows the new name. Then push once
more, since Vercel deploys on a push, not on a rename.

**The testing site** is the branch `preview/testing`. New work goes there
first, and from there to `main` once it has been looked at. Its address
stays the same from build to build: Vercel names it
`<project>-git-<branch>-<team>.vercel.app`, here
`creative-companion-git-preview-testing-creative-companion1.vercel.app`.
Add `/new-look` to see the new Home there. A branch made at a commit
that is already built (for example straight from `main`) gets no site of its
own until something new is pushed to it: Vercel builds on a push of new
work, not on a new branch name.

A branch that was made before `vercel.json` reached `main` does not have
the rule yet, so it still makes previews until it is updated from `main`.

With no preview, Vercel's build check no longer runs on pull requests. The
**Checks** workflow (`.github/workflows/checks.yml`) runs instead on every
pull request that is not a draft: typecheck, lint, tests and the hosted
build (`npm run build:hosted`, the build Vercel makes for the live site).
A pull request that only changes Markdown or `docs/` skips it. On a private
repository it uses GitHub Actions minutes (2,000 a month on GitHub Free);
if they run out the workflow stops starting, so run `npm run check` on your
own computer before merging.

Limits the app already respects:
- Vercel's 4.5 MB request cap: photos up to 5 MB are resized well below it
  in the browser, and hosted recordings are capped at 4 MB.
- Function time: AI routes declare 300 seconds.

## 5. ElevenLabs (approval)

- In the account's settings, make sure recordings are **not** used to train
  its models. The voice-note notice and `/privacy` say this is set.
- The app deletes each transcript after use. ElevenLabs keeps backups for
  up to 30 days, and its debugging and moderation logs may keep request
  data. The app never claims zero retention.

## 6. After the first deploy: verify

Run from your own computer, with `.env.local` holding the same Supabase
project and its secret key:

```bash
CC_E2E_BASE=https://<your domain> npm run e2e:hosted
```

All checks must pass (23 at the time of writing). The script creates and
removes two throwaway accounts.

Then by hand, signed in as yourself after `npm run accounts -- add <you>`:

1. A sign-in email arrives, and the link works on a phone and on a laptop.
2. Create a wedding, add 8–12 photos, details and a note.
3. Record a voice note of about a minute, then transcribe it.
4. Generate the narrative (this uses the real Anthropic key), edit,
   approve, then generate the carousel and blog. Copy and download them.
5. Sign out and back in: everything is still there.
6. Delete a throwaway wedding: it is gone.
7. Click generate twice quickly: the second click says it is still
   working.

## 7. Adding trial users

```bash
npm run accounts -- add person@studio.com
```

Tell them the address of the site and to sign in with that email. To remove
someone and everything they stored, run
`npm run accounts -- remove person@studio.com`.

To give a tester the whole app with a bigger allowance (adds the account
if needed), run `npm run accounts -- tester person@studio.com`. See
"Tester accounts" in `docs/plans-and-billing.md`.
