# Security

What to do on a bad day comes first. After it: what to check regularly, how
the app keeps people out, and what isn't covered. No app is impossible to
break into.

- [A plan for a bad day](#a-plan-for-a-bad-day)
- [Regular checks](#regular-checks)
- [Settings only you can check](#settings-only-you-can-check)
- [Known limits](#known-limits)
- [How the app protects people](#how-the-app-protects-people)

## A plan for a bad day

**Which of these is happening?**

| What you see | Start here |
| --- | --- |
| A key was posted, sent or saved somewhere it shouldn't be | [Replace that key](#3-replace-the-keys), then step 4 |
| One account is doing something odd | [One account](#one-account) |
| The app broke right after an update | [A bad update](#a-bad-update) |
| Someone got in, or you can't tell | Every step, in order |

Write down the time you noticed and everything you do.

### 1. Shut the door

1. **The site:** Vercel, open the project, Settings, General, **Pause
   Project**. It asks you to type the project's name. Visitors see an error
   page. Nothing is lost.
2. **The database:** pausing the site does not close it, because people can
   reach it directly. In Supabase, Integrations, Data API, turn **Enable
   Data API** off. Supabase's guide doesn't say whether this also closes
   photo files and sign-in, so do step 3 as well.

While the site is paused, planned posts don't go out and the app's own
alerts probably stop. Stripe keeps retrying its messages for three days.

#### One account

In Supabase, Authentication, Users, ban the person. A ban only stops new
sign-ins, so also end the ones they have. In the SQL editor, save a copy of
what `select * from auth.sessions where user_id = '<their id>';` shows, then
run `delete from auth.sessions where user_id = '<their id>';`. The app turns
them away at once. Direct access to the database can last up to an hour.

#### A bad update

In Vercel, Deployments, open the last good one and choose **Instant
Rollback**. Two things to know:

- It brings back the old version **with the keys it had then**.
- After it, new versions **don't go live by themselves**. When the fix is
  ready, open the project's overview, **Manage** on the production tile, and
  promote the new version. Do this before turning any old key off.

### 2. Save the evidence

Do this before changing more. Logs disappear quickly, some within a day.

- Vercel: Logs. Supabase: Logs (API, Auth, Postgres, Storage). Stripe:
  Developers, Events. Download or screenshot what covers the time.
- The app: the Security section of the admin board.
- In Supabase's SQL editor, run `select * from auth.sessions;` and download
  the result. It shows who was signed in, when and from where.

### 3. Replace the keys

First your own accounts: a new password and two-step sign-in on your email,
Supabase, Vercel, GitHub and Stripe. Remove access tokens you don't
recognize there.

**If you paused the site in step 1,** replace the keys below now, turn the
old ones off, and test everything in step 6. Otherwise, for each key: make a new one, put it in Vercel (Settings, Environment
Variables), redeploy, check that the app works, and only then turn the old
one off. **If someone is using a key right now, turn it off first.** That
part of the app stops until the new one is in.

**Tonight, if someone got in:**

| Key in Vercel | What a thief could do | How to replace it |
| --- | --- | --- |
| `SUPABASE_SECRET_KEY` | Read and change everything | Supabase, Settings, API Keys: create a new secret key, then delete the old one (it can't be brought back). Also change it in the `.env.local` file on your computer. If the older `service_role` key still works there, disable the legacy keys |
| `CC_DEMO_KEY` | Use the server's own functions | Run `openssl rand -hex 32`. Put it in Vercel and redeploy, then at once run `update public.public_limits set key_hash = encode(sha256(convert_to('<the new key>', 'UTF8')), 'hex');` in the SQL editor. Client links, plans and publishing fail for the minutes in between |
| `STRIPE_SECRET_KEY` | See customers and payments | Stripe, API keys, the ⋯ menu, **Rotate key**. Choose **Now** if it's being misused |
| The database password (not in Vercel) | Read and change everything | Supabase, Database, Settings, **Reset database password**. The app doesn't use it |
| `CC_REVIEW_CODE` | Sign in as the App Review account | Delete it, or 10 new random digits |

**Then, if they may have been seen too:**

| Key | How to replace it | What people notice |
| --- | --- | --- |
| `STRIPE_WEBHOOK_SECRET` | Stripe, Webhooks, your endpoint, ⋯, **Roll secret** | Nothing |
| `CC_SOCIAL_KEY` | `openssl rand -hex 32` | Everyone connects their social accounts again. The new key doesn't cancel sign-ins already taken: tell people to remove Creative Companion in each platform's own settings |
| `CRON_SECRET` (or `CC_CRON_SECRET`) | `openssl rand -hex 32`, then the same value in `audit_settings` ([admin-board.md](admin-board.md)) and in any Supabase job that sends it ([publishing.md](publishing.md)) | Posts wait until it's in |
| `ANTHROPIC_API_KEY`, `ELEVENLABS_API_KEY`, `ELEVENLABS_TTS_API_KEY` | Each service's own site | Nothing |
| `RESEND_API_KEY` | Resend. If Supabase's email settings (SMTP) use the same key, change it there too, or sign-in emails stop | Nothing |
| `CC_PUSH_PRIVATE_KEY`, `CC_APNS_KEY` | [publishing.md](publishing.md), [ios-app.md](ios-app.md) | Browser notifications must be turned off and on again |
| The `..._APP_SECRET` and `..._CLIENT_SECRET` pairs, and the Google and Apple sign-in secrets saved in Supabase | Each platform's developer page | Some may have to connect again |

**Sign everyone out** if someone may be signed in as another person. After
saving the list in step 2, run `delete from auth.sessions;`. The app asks
everyone to sign in again at once. Direct access to the database can last up
to an hour, so leave the Data API off until then.

### 4. Find out what happened

Whose information, which information, since when, and is it over?

### 5. Tell people

- **If someone's information was seen or taken,** tell them quickly and
  plainly: what happened, what was involved, what you did and what they
  should do.
- **The law may set a deadline.** US states each have their own rules, and
  for people in Europe or the UK it can be 72 hours from when you find out.
  Talk to a lawyer the same day.
- **The services involved.** Supabase, Vercel, Stripe and the social
  platforms each have a security contact.

### 6. Open up again

Only when the hole is closed, the keys are replaced and an hour has passed
since signing everyone out. Turn the Data API back on. In Vercel, Settings,
General, **Resume Project**. Sign in, open a shoot and check a client link.
Then add a test that fails without the fix, and a line to
[the table below](#how-the-app-protects-people).

## Regular checks

- **Every week, by itself:** `.github/dependabot.yml` opens a pull request
  on Mondays with newer versions of outside code.
- **Every week, by Claude** (ask for "the regular outside-code check"): `npm audit`, and the security news of
  [Next.js](https://nextjs.org/blog),
  [Supabase](https://supabase.com/changelog) and
  [ffmpeg](https://ffmpeg.org/security.html). Read the news too: in December
  2026 `npm audit` found nothing while Next.js had already released fixes.
  And no tool here watches ffmpeg, the program inside `ffmpeg-static` that
  opens people's videos. Its newest release still has version 7.0.2, from
  2024. When a rebuilt one appears, take it.
- **Before each release:** `npm run check`.

## Settings only you can check

These live in dashboards, so no test can see them.

- **GitHub:** make the repository private, unless you want the code public.
  In Settings, Advanced Security, turn on Dependabot alerts, Dependabot
  security updates, and secret scanning with push protection if your plan
  offers them.
- **Supabase:** "Allow new users to sign up" is **off**, rate limits are
  set, the older `anon` and `service_role` keys are disabled if nothing uses
  them, and every file in `supabase/migrations/` has been run
  ([deployment.md](deployment.md)). Leave CAPTCHA off for now: the sign-in
  page can't answer one yet, so turning it on would lock everyone out.
- **Two-step sign-in** on your email, Supabase, Vercel, GitHub, Stripe and
  Resend.

## Known limits

- **The video program is old.** ffmpeg 7.0.2 has known holes. The worst one
  found (CVE-2026-70632, a made-up CineForm video) is closed by allowing only
  about 50 of its 500 decoders, but another could turn up in one of those. A
  hole there could reach the server's keys. A few rare kinds (GoPro CineForm,
  JPEG 2000, FFV1) and anything larger than 8K are kept but not converted.
  Two more holes (CVE-2026-145314 in MPEG-2 video, CVE-2025-1594 in making
  AAC sound) are closed by switching off the parts they need.
- **One busy account can use up the day's AI for everyone** (`ai_limits`).
- **Plan limits can be stepped around.** Someone technical can save shoots
  and photos straight to their own part of the database, past the monthly
  number and storage of their plan. AI use is still counted. Deleting an
  account and being invited again starts a new trial.
- Whoever opens a sign-in email is signed in. There is no second step.
- Try limits held in memory (`rateLimiter`) count per running copy of the
  server, so a busy day allows a few more tries than written. Someone who
  knows the App Review address can also use up its tries for ten minutes.
- Page scripts may be written inline (`src/lib/securityHeaders.ts`), because
  the framework needs it. So text from people must never be put on a page
  as HTML.
- Originals keep everything the camera wrote, including where a photo was
  taken. Only the owner can download them.
- The security log keeps a removed account's email address, so that a
  removal can be looked into.

## How the app protects people

A request passes these in order. Each works even if the one before fails.

1. `handle()` in `src/lib/http.ts` wraps the API routes. It refuses requests
   sent by other websites, finds out who is signed in (`src/lib/auth.ts`)
   and hands the route only that person's storage. (`src/proxy.ts` only
   chooses between the landing page and the app. It is not a lock.)
2. `src/lib/supabaseStorage.ts` asks the database *as that person*, never
   with an all-powerful key.
3. The database's own rules (row-level security, in `supabase/migrations/`)
   refuse every row and file that isn't theirs. This lock matters most,
   because people can call the database directly, without the app.

So never trust an address, id or plan only because it came from the
database: a signed-in person may have put it there themselves.

| If someone tries to | What stops them | Where | Test |
| --- | --- | --- | --- |
| Open another photographer's shoots, clients or photos | The database's rules on every table and file bucket | `supabase/migrations/` | `supabase-rls` (also fails if a new table has no rule, or a looser one) |
| Read the database without signing in | Visitors can read no table, and can call only functions that ask for the server's key (`CC_DEMO_KEY`) or say whether an update was run | `check_public_key` in `*_public_site.sql` | `supabase-rls` |
| Upload a "video" that opens other files or websites, or fills the server's memory | ffmpeg opens only common video types of a sensible size, only from disk, and isn't handed the server's keys | `SAFE_INPUT` in `src/lib/ffmpeg.ts` | `playable-video` |
| Make the server call a private address | Bluesky and notification addresses must be public `https`; photos must be the app's own; websites it reads can't be private addresses | `src/lib/publicAddress.ts`, `isPhotoLink` in `src/lib/supabaseStorage.ts`, `src/lib/site/fetchSite.ts` | `publishing`, `site`, `site-fetch` |
| Post to someone's Instagram using a stolen table | Social sign-ins are sealed with a key the database never sees | `src/lib/social/seal.ts` | `publishing` |
| Get something published, sent or deleted by a misheard word | The companion asks first | `RISKY` in `src/lib/voiceAgent/plan.ts` | `press-button`, `voice-agent` |
| Guess the App Review code | 10 digits, 10 tries every 10 minutes | `src/lib/reviewSignIn.ts` | `ios-app` |
| Fake a payment | Stripe signs its messages, and the signature is checked | `src/lib/billing/stripe.ts` | `plans` |
| Change someone's account quietly | The database records it, and alerts you unless you did it on the admin board or it is ordinary billing | [admin-board.md](admin-board.md), "Security" | `supabase-rls` |

Tests are in `tests/`, named `<name>.test.ts`.
