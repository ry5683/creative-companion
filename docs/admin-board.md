# The admin board

`/admin` is the founder's view of Creative Companion: who signed up, which
plan each person is on, what they use and what it costs, and the feedback
inbox. It's in the account menu as **Admin**, shown only to the founder's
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
| Feedback | Every note from the Feedback button, with who sent it and from which page. Mark done, move back, reply by email. Notes are still emailed too |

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
- `src/app/api/admin/board`, `src/app/api/admin/feedback` and
  `src/app/api/admin/revenue` (`src/lib/admin/revenue.ts` and
  `revenueServer.ts`).
- `src/components/admin/`: `AdminBoard.tsx` (the page and Overview) and a
  file per section.
- To add a number: add it to an `admin_*` function (keep it a count), to
  `RawUsage` or `RawPerson`, work it out in `board.ts` with a test, and show
  it in the section's component.
