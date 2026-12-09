# The admin board

`/admin` is the founder's view of Creative Companion: who signed up, which
plan each person is on, what they use and what it costs, revenue, letting
people in, and the feedback inbox. It's in the account menu as **Admin**, shown only to the founder's
account.

It never shows anyone's shoots, photos, drafts or post text: only counts,
dates and plan details. Feedback is the exception, because people write it
to you on purpose.

## Sections

| Section | What's in it |
| --- | --- |
| Overview | People, active today / this week / 30 days, paying people per plan, free trials vs the Free plan, testers, AI requests and their estimated cost, what's left after AI, the site-wide AI limit today, feedback to read |
| People | Everyone with an account: plan in plain words (a free trial always says it's a trial and when it ends), joined, last seen, sign-in methods, shoots, AI requests, AI cost, what they pay a month, what they use most. Filter by plan, find by email |
| Revenue | From Stripe: monthly recurring revenue (and a year at that rate), paying subscribers, Stripe trials, failed payments, churn, average per subscriber; for the period, what customers paid, Stripe's card fees, Stripe Billing and Tax, refunds, disputes, what you keep, AI cost and what's left after AI; subscribers per plan; six months of what you kept. Says "test mode" while Stripe is in test mode |
| Usage | Features used most, the way in (invited, signed in, made a shoot, approved a post, came back), landing-page click-throughs, the quick-start and approval measures (the old Insights page), and a day-by-day table |
| Invites | People waiting to get in (they tried to sign in without an account, asked for access on the sign-in page, or joined the early-access list) with **Approve and invite** and **Decline**; invite anyone directly; tester requests with **Make tester** and **Not now**; invite codes (make, copy, turn off); recently decided |
| Security | Every change to someone's account that they didn't make themselves (plans, testers, admins, trial ends, emails, sign-in methods, bans, allowances), who made it, and when. "Needs a look" shows the alerts; "Everything" adds your own board changes and Stripe's billing updates |
| Feedback | Every note from the Feedback button, with who sent it and from which page. Mark done, move back, reply by email. Notes are still emailed too |
| Setup | Every feature that waits on a setup step: which are hidden from people and the steps still to do for each, and which are working. **Check again** re-runs the checks. Works even before this board's own migration is run ([feature-readiness.md](feature-readiness.md)) |

`/insights` now opens the Usage section.

## Who can open it

Two locks, and both must open:

1. **The app:** only the account whose email is `CC_FOUNDER_EMAIL`
   (`src/lib/founder.ts`). Anyone else gets "this page is for the person
   running Creative Companion".
2. **The database:** every `admin_*` function needs the server's key
   (`CC_DEMO_KEY`) *and* runs as the signed-in person, who must be listed
   in `public.admins`. So a leaked server key alone shows nothing, and
   neither does any other account.

Run on your own computer (no accounts), the board shows a made-up sample and
says so.

## Setting it up (once)

1. Run `supabase/migrations/20261215000000_admin_board.sql` in the Supabase
   SQL editor (after the earlier migrations).
2. Sign in to the app once with your own email, then in the SQL editor run:

   ```sql
   select public.make_admin('you@example.com');
   ```

3. Check Vercel has `CC_FOUNDER_EMAIL` (your email) and `CC_DEMO_KEY` (it
   already does if plans or review links work). Redeploy if you changed
   either.
4. For Revenue: give the Stripe restricted key **Balance: Read** (see
   "Revenue from Stripe" below).
5. For Invites: run `supabase/migrations/20261216000000_invites.sql`, and
   add `SUPABASE_SECRET_KEY` to Vercel (Supabase, Project Settings, API
   Keys, a **secret** key; it may already be there for plugin connect
   codes). Redeploy. Keep "Allow new users to sign up" **off** in Supabase.
6. For Security: run `supabase/migrations/20261217000000_audit.sql`. Alerts
   go out by email (Resend, already set if feedback emails reach you) and as
   a notification on any device where you turned notifications on for the
   app. They're sent by the every-minute job from publishing setup
   (docs/publishing.md). For alerts within seconds instead, also run (with
   your own `CRON_SECRET`, or `CC_CRON_SECRET` if that's the one you set):

   ```sql
   insert into public.audit_settings (id, alert_url, alert_secret)
   values (true, 'https://creative-companion.app/api/admin/alerts', '<CRON_SECRET>')
   on conflict (id) do update set alert_url = excluded.alert_url, alert_secret = excluded.alert_secret;
   ```

## Security

The database watches accounts itself, with triggers, so nothing gets past
it: not the app's server, not the Supabase dashboard or SQL editor, not
Supabase's sign-in service, not anyone holding a server key. Each change
to someone's account that they didn't make themselves is written to
`public.audit_log` with who made it. Only an admin can read it (the board's
Security section); nobody can write to it except the triggers.

Watched: free plans given or taken (tester, gifts), a trial's end date, the
paid plan and its status, the Stripe customer, admins added or removed,
plan and site-wide allowances, accounts made or removed, email or phone
changes, bans, a password being set (the app has no passwords), account
roles, and sign-in methods added or removed.

Alerts (email and notification): every change except the ones you made on
this board, Stripe's billing updates (the person paid, canceled or a
payment failed), new accounts (you approved them), and a sign-in method
Supabase adds when someone signs in a new way. Those are still listed
under "Everything". A change you make yourself in the SQL editor does alert:
the database can't tell you from anyone else with the dashboard.

If an alert wasn't you: change your Supabase and Vercel passwords (and turn
on two-step sign-in), rotate the Supabase secret key, `CC_DEMO_KEY` (and its
hash) and `CRON_SECRET` (or `CC_CRON_SECRET`), then check the Security section for what else
changed.

## Invites

Sign-up stays invite-only: Supabase's "Allow new users to sign up" stays
off, so nobody can make an account by themselves. The app's server makes
it, with the secret key, only when you say so:

- **Requests.** Someone without an account who tries to sign in (the reply
  they see doesn't change, so it can't be used to find out who's a
  member), fills in **Ask for access** on the sign-in page, or joins the
  early-access list lands in **Waiting to get in**. You get one email the
  first time each address asks. **Approve and invite** makes their account
  and emails the invitation ("You're in", with a Sign in button that fills
  in their email). Everyone already on the early-access list was added
  when the migration ran.
- **Invite someone directly:** type an email, the same thing happens.
- **Invite codes.** Make a code for a group (how many people, how long it
  works). On the sign-in page they choose **I have an invite code**; a
  working code makes their account and sends their sign-in link, and you
  get an email. Each visitor gets 10 code tries a day and 5 requests a day.
- **Testers.** People ask from their Plan page (**Ask to be a tester**,
  with an optional note); you get an email. Only you can say yes, here or
  with **Make tester** on anyone in People (**Stop testing** undoes it,
  leaving their paid plan or Free). The database refuses anyone else.

Locally the section is a made-up sample that remembers what you do until
the server stops. The code to try on the local sign-in page is
`CC-SPRG-26QX`.

## Revenue from Stripe

Revenue reads Stripe with the same `STRIPE_SECRET_KEY` as billing, so it
needs one more permission: in Stripe, Developers, API keys, edit the
restricted key and set **Balance** to **Read**. Without it the section says
Stripe refused. MRR uses list prices, before coupons. "You keep" comes from
Stripe's balance, so it matches your payouts. Stripe is asked at most once
every 5 minutes per period (`src/lib/admin/revenueServer.ts`); the math is
in `src/lib/admin/revenue.ts`, in cents.

## What AI costs

The database keeps each AI request's kind and token counts, not the model,
so the cost is worked out from the kind in `src/lib/admin/costs.ts`: prices
per million tokens for the main model (Claude Sonnet 5.5) and the small one
(Claude Haiku 5.5), and which kinds use the small one. When Anthropic's
prices change, change them there. Voice notes are counted but not priced
(ElevenLabs bills by the minute).

## How the code fits together

- `supabase/migrations/20261215000000_admin_board.sql`: `admins`,
  `feedback`, `send_feedback()`, and the admin functions `admin_people()`,
  `admin_usage()`, `admin_feedback()`, `admin_feedback_done()`.
- `src/lib/admin/`: `types.ts` (what the database returns), `board.ts`
  (pure: plan labels, costs per person, features, the way in, the daily
  table), `costs.ts` (prices), `sample.ts` (the local sample), `server.ts`
  (server only: the two locks and the database calls).
- `supabase/migrations/20261216000000_invites.sql`: `access_requests`,
  `invite_codes`, `tester_requests`, the signed-out `request_access()` and
  `redeem_invite_code()` (server key, per-visitor limits), `request_tester()`
  and `my_tester_request()` (signed in), and the admin functions.
- `supabase/migrations/20261217000000_audit.sql`: `audit_log`, the
  triggers, `audit_actor()` (who is connected), `claim_audit_alerts()`
  (server key), `admin_audit()` and `admin_audit_seen()`.
  `src/lib/admin/audit.ts` (plain words, the email and notification),
  `alertsServer.ts`, `src/app/api/admin/alerts` (called by the database),
  `src/app/api/admin/security`, `src/components/admin/SecuritySection.tsx`.
- `src/lib/letIn.ts` (makes the account, the invitation email),
  `src/lib/joining.ts` (asking, codes, tester requests, the founder's
  emails), `src/lib/admin/invites.ts` and `invitesServer.ts`;
  `src/app/api/admin/invites`, `src/app/api/access/*`,
  `src/app/api/tester-request`; `src/components/JoinOptions.tsx` (sign-in
  page), `TesterAsk.tsx` (Plan page), `admin/InvitesSection.tsx`.
- `src/app/api/admin/board`, `src/app/api/admin/feedback` and
  `src/app/api/admin/revenue` (`src/lib/admin/revenue.ts` and
  `revenueServer.ts`).
- `src/components/admin/`: `AdminBoard.tsx` (the page and Overview) and a
  file per section.
- To add a number: add it to an `admin_*` function (keep it a count), to
  `RawUsage` or `RawPerson`, work it out in `board.ts` with a test, and show
  it in the section's component.
