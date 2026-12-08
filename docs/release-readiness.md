# V1 release readiness (pre-deployment)

Status on 2026-11-24. **V1 is not released.** The hosted version is deployed
at `https://creative-companion.app` (Vercel Hobby) and passes the automated
live checks (`e2e:hosted` 25/25 against the real site), but the hand checks
in `deployment.md` section 6 are still to do and no trial user is invited.
Stage A has not been run on a tester's Mac. See `release-progress.md`,
"Deployment", for what was set up and how it was checked. The sections
below were written before the deploy.

## Features verified

Core workflow (both versions): create a wedding, then:
- photos and confirmed details
- typed and voice notes
- narrative, carousel and blog drafts
- editing, approval and targeted revision
- follow-up questions, brand voice and preference learning
- copy and export
- complete deletion
- requests from other websites refused

These were covered by the existing automated tests and earlier milestone
checks. They are unchanged by the release work.

Hosted additions, each verified against the live Supabase project:

| Area | Evidence |
| --- | --- |
| Per-user isolation (database) | 19 PGlite policy tests (mutation-checked); live `tests/live-supabase.test.ts` 8/8 |
| Sign-in and isolation through the app | `npm run e2e:hosted` 25/25 against a production build: two real accounts, real sign-in links |
| Sign-out | The old session cookie is refused afterwards |
| Photo deletion | Removed from storage; reads bypass Supabase's CDN cache, a bug found live and fixed |
| AI limits | 6 simultaneous starts from one user → exactly 1 runs (live); daily and site limits in PGlite |
| Size limits, safe errors, logs free of content | Unit tests |
| Hosted privacy text | `/privacy` page and hosted wording, checked in e2e |

## Checks passed

`main` plus B5: typecheck, lint, 202 tests and the production build pass.
The opt-in live tests pass 8/8, and the hosted e2e passes 25/25.

## Security verification

- **Server-side session check on every API route.** A test fails if any
  route skips it. Only sign-in, sign-out and "who am I" run signed out.
- **Row-level security** on all user data, so the database itself refuses
  cross-account access. The hosted app holds the secret key only if
  connect codes for the plugin are switched on (docs/deployment.md), and
  then uses it in one place: `src/lib/connectServer.ts`.
- **Invite-only accounts.** The sign-in form doesn't reveal who has an
  account.
- **Same-site-only redirects** after sign-in, and requests from other
  websites are refused.
- **Usage limits** cannot be bypassed by calling the API directly. Users
  cannot write, reset or refund the usage ledger.

## Known limitations

- Supabase's built-in email reaches only your own team members. Custom
  SMTP is required before any trial user can sign in.
- Sign-in links in Supabase's default email template only work in the
  browser that asked for them, until the template is switched (see
  deployment.md).
- Hosted voice notes are limited to about three minutes. A longer one is
  refused after upload; recording isn't stopped in the browser.
- Writes to one project from two server instances at once could overlap.
  The window is milliseconds.
- A user can end their own running AI call early. Each call still counts
  toward their daily limit.
- Free-tier Supabase projects pause after inactivity.
- Writing quality has not been judged by real photographers. That is what
  the trial is for.

## Tester instructions

- Stage A, local: README "For testers" and `docs/tester-acceptance.md`.
- Hosted: `docs/deployment.md` section 7.

## Deployment instructions

`docs/deployment.md`.

## Remaining manual configuration

See `docs/deployment.md` sections 3–5: Supabase sign-up off, URLs, SMTP,
the email template, Vercel environment variables, and ElevenLabs training
opt-out.

## Outstanding risks

- Provider terms can change. The retention statements were checked against
  provider documentation on 2026-11-24.
- Anthropic: the model in use isn't on the 30-day "Covered Models" list.
  Flagged content can be kept for up to 2 years.
- ElevenLabs keeps backups for up to 30 days, and its debugging and
  moderation logs keep request data for an undocumented period.
- Stage A has not been verified on a real tester's Mac.
- One real AI generation through the hosted app is still to be done after
  deploy. It uses the real key.

## Steps requiring founder approval

1. Merge the B5 PR.
2. Vercel Pro (about $20/month), and import the repository.
3. Supabase settings: sign-up off, URLs, custom SMTP (with the sender
   service and domain), and the email template.
4. A separate Anthropic "Hosted" workspace, key and spend limit.
5. ElevenLabs plan and quota, with the training opt-out confirmed.
6. Production deploy, then the verification in deployment.md section 6.
7. Inviting the first trial users.
