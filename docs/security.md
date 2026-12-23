# Security

How the app keeps people out and keeps customers apart, what to do on a bad
day, and what to check regularly. No app is impossible to break into, so
this page also says what isn't covered.

- [How a request is checked](#how-a-request-is-checked)
- [What protects what](#what-protects-what)
- [A plan for a bad day](#a-plan-for-a-bad-day)
- [Regular checks](#regular-checks)
- [Settings only you can check](#settings-only-you-can-check)
- [Known limits](#known-limits)

## How a request is checked

Each step works even if the one before it fails.

1. `src/proxy.ts` sends anyone signed out away from the app's pages.
2. `handle()` in `src/lib/http.ts` wraps the API routes. It refuses
   requests sent by other websites, finds out who is signed in
   (`src/lib/auth.ts`) and hands the route only that person's storage.
3. `src/lib/supabaseStorage.ts` asks the database *as that person*, never
   with an all-powerful key.
4. The database's own rules (row-level security, in `supabase/migrations/`)
   refuse every row and file that isn't theirs. This is the lock that
   matters most: people can call the database directly, without the app.

Because of step 4, never trust an address, id or plan just because it came
from the database: a signed-in person may have put it there themselves.

## What protects what

| If someone tries to | What stops them | Where | Test |
| --- | --- | --- | --- |
| Open another photographer's shoots, clients or photos | The database's rules on every table and file bucket | `supabase/migrations/` | `tests/supabase-rls.test.ts` (it also fails if a new table has no rules) |
| Read the database without signing in | Signed-out visitors can read no table, and can only call functions that need the server's key (`CC_DEMO_KEY`) | `check_public_key` in `20261206000000_public_site.sql` | `tests/supabase-rls.test.ts` |
| Upload a "video" that makes the server open other files or websites | ffmpeg may only open real video types, only from disk, and is never given the server's keys | `SAFE_INPUT` in `src/lib/ffmpeg.ts` | `tests/playable-video.test.ts` |
| Make the server call a private address | Only public `https` addresses, and photos only from the app's own storage | `src/lib/publicAddress.ts`, `isPhotoLink` in `src/lib/supabaseStorage.ts`, `src/lib/site/fetchSite.ts` | `tests/publishing.test.ts` |
| Post to someone's Instagram using a stolen table | Social sign-ins are sealed with a key the database never sees | `src/lib/social/seal.ts` | `tests/publishing.test.ts` |
| Guess the App Review code | 10 tries every 10 minutes, and a 10-digit code | `src/lib/reviewSignIn.ts` | `tests/ios-app.test.ts` |
| Fake a payment | Stripe signs its messages, and the signature is checked | `src/lib/billing/` | `tests/plans.test.ts` |
| Change someone's account quietly | The database records it and alerts you | [admin-board.md](admin-board.md), "Security" | `tests/supabase-rls.test.ts` |

## A plan for a bad day

Do the steps in order. Don't delete anything: it is the evidence.

### 1. Shut the door

- **Everything looks wrong:** in Vercel, open the project, then Settings,
  General, **Pause Project**. The site goes offline, and nobody loses any data. People can
  still reach the database directly, so also do step 2.
- **One account looks wrong:** in Supabase, Authentication, Users, ban that
  person.
- **A bad update:** in Vercel, Deployments, open the last good one and
  choose Instant Rollback.

### 2. Replace the keys

Lock your own accounts first: new passwords and two-step sign-in on
Supabase, Vercel, GitHub, Stripe and your email. Then make a new key at each
service, put it in Vercel (Settings, Environment Variables), redeploy, and
only then turn the old one off. If a key is being misused right now, turn
it off first; that part of the app stops until the new one is in.

| Key in Vercel | What a thief could do with it | Where to replace it | What happens after |
| --- | --- | --- | --- |
| `SUPABASE_SECRET_KEY` | Read and change everything. **Replace first.** | Supabase, API keys | Nothing people notice |
| `CC_DEMO_KEY` | Use the server's own functions | `openssl rand -hex 32`, then set its hash in the database ([deployment.md](deployment.md), section 2) at the same time | Links, plans and publishing fail until both match |
| `CC_SOCIAL_KEY` | Open the sealed social sign-ins, if they have the table too | `openssl rand -hex 32` | Everyone connects their social accounts again |
| `STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET` | See customers and payments | Stripe, Developers | Nothing people notice |
| `CRON_SECRET` (or `CC_CRON_SECRET`) | Start the every-minute job | `openssl rand -hex 32`; also update `audit_settings` ([admin-board.md](admin-board.md)) | Posts wait until it's in |
| `ANTHROPIC_API_KEY`, `ELEVENLABS_API_KEY`, `ELEVENLABS_TTS_API_KEY` | Spend your money | Each service's console | Nothing people notice |
| `RESEND_API_KEY` | Send email as you | Resend | Nothing people notice |
| `CC_PUSH_PRIVATE_KEY`, `CC_APNS_KEY` | Send notifications as you | [publishing.md](publishing.md), [ios-app.md](ios-app.md) | People turn browser notifications on again |
| The `..._APP_SECRET` and `..._CLIENT_SECRET` pairs | Pretend to be the app to Instagram, LinkedIn and the rest | Each platform's developer page | People may have to connect again |

If someone may be signed in as another person, sign everyone out: in the
Supabase SQL editor run `delete from auth.sessions;`. People stay signed in
for up to an hour more, until their current pass runs out.

### 3. Find out what happened

Write down the time you noticed and every step you take. Look at the admin
board's Security section, Vercel's logs, Supabase's logs (Auth, Postgres,
Storage) and Stripe's events. Save copies, because logs are deleted after a
while. The questions: whose information, which information, since when, and
is it over?

### 4. Tell people

- **If someone's information was seen or taken:** tell those people quickly
  and plainly: what happened, what was involved, what you did, what they
  should do.
- **The law may set a deadline.** US states each have their own rules, and
  for people in Europe or the UK it can be 72 hours from when you find out.
  Talk to a lawyer the same day.
- **The service involved:** Supabase, Vercel, Stripe and the social
  platforms each have a security contact, and some require you to tell them.

### 5. Close the hole

Fix it, add a test that fails without the fix, and add a line to the table
above.

## Regular checks

- **Every Monday, by itself:** `.github/dependabot.yml` opens a pull request
  with newer versions of outside code. Known security fixes can come sooner
  once Dependabot security updates are on (below).
- **Every month, by hand:** `npm audit`, and the security news of
  [Next.js](https://nextjs.org/blog) and [Supabase](https://supabase.com/changelog).
  Read the news too: in December 2026 `npm audit` found nothing while
  Next.js had already released fixes.
- **Before each release:** `npm run check`.

## Settings only you can check

These live in dashboards, so no test can see them.

- **GitHub:** make the repository private, unless you want the code public.
  In Settings, Advanced Security, turn on Dependabot alerts, Dependabot
  security updates, secret scanning and push protection.
- **Supabase:** "Allow new users to sign up" is **off**, the rate limits are
  set, CAPTCHA is on, and every migration in `supabase/migrations/` has run
  ([deployment.md](deployment.md)). Turn CAPTCHA on only after the sign-in
  page can send its answer; it can't yet.
- **Two-step sign-in** on Supabase, Vercel, GitHub, Stripe, Resend and the
  email account that can reset them.

## Known limits

- One very active account can use up the whole day's AI allowance for
  everyone (`ai_limits`).
- Whoever opens a sign-in email is signed in. There is no second step.
- The try limits held in memory (`rateLimiter`) count per running copy of
  the server, so a busy day allows a few more tries than written.
- Page scripts may be written inline (`src/lib/securityHeaders.ts`), because
  the framework needs it. So text from people must never be put on a page
  as HTML.
- Originals keep everything the camera wrote, including where a photo was
  taken. Only the owner can download them, and every copy the app shows or
  sends has it removed.
- The audit log keeps a removed account's email address, so that a removal
  can be looked into.
