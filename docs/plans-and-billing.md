# Plans and billing

Creative Companion has three plans. What each one is called, costs and
unlocks is written once, in `src/lib/plans.ts`; the counted allowances are
also kept in the database (`supabase/migrations/20261207000000_plans.sql`,
table `plan_limits`), where they are enforced.

| | Free | Creator | Studio |
| --- | --- | --- | --- |
| Price | $0 | $20/mo or $200/yr | $40/mo or $400/yr |
| Shoots (rolling 30 days) | 3 | 30 | Unlimited (300 fair use) |
| What a shoot makes | Social post | + blog post, TikTok script | same |
| Platforms previewed at once | 2 | all 6 | all 6 |
| AI requests a day | 25 | 80 | 200, two at once |
| Lightroom and Resolve | no | yes | yes |
| Blog matched to your site | no | yes | yes |
| Client voices | no | no | up to 25 |
| Client review links, week planner, monthly report | no | no | yes |
| Publish for you (connected accounts, Calendar) | no | no | yes |
| The companion (modes, moods, shapes, colors) | **always, for everyone** | | |

Every new account gets **14 days of Studio, with no card**. After that it
is on Free unless it pays, and keeps everything it made.

## How it works

- **Who's on what:** `public.subscriptions`, one row per account, made the
  first time the app asks (`my_plan()`). Nobody can write their own row.
  The plan in force is, highest first: what they pay for (active, or past
  due while Stripe retries the card), a plan the founder gave them
  (`granted_plan`), and the 14-day trial.
- **Limits:** a shoot is counted when it's made (`start_shoot()`), and
  deleting one doesn't give it back. AI requests are counted by the
  existing ledger (`start_ai_call()`), which now takes each plan's daily
  allowance. The site-wide daily ceiling in `ai_limits` still applies.
- **Features:** `requireFeature()` and `requireOutputs()` in
  `src/lib/billing/plan.ts`, called by the routes. A refusal has status
  402 and code `NEEDS_CREATOR` or `NEEDS_STUDIO`; a used-up month has
  code `SHOOT_LIMIT`.
- **Where people subscribe:** the Plan page (`/plan`, `PlanView` in
  `src/components/PlanSection.tsx`). It's reached from the account menu
  ("Plan", with the current plan beside it), Settings (a short Plan
  summary), the upgrade sheet ("Compare plans", which opens by itself on
  any plan refusal), and Home's plan line (`PlanNudge`: one shoot left this
  month, none left, the trial's last 3 days, or a failed payment; never for
  testers, gifts, Studio, while billing is off, or during the tour). The
  guided tour has a stop on the menu item and one on the page.
- **Paying:** `POST /api/billing/checkout` opens Stripe Checkout;
  `POST /api/billing/portal` opens Stripe's billing page, where people
  switch plans, change cards, see invoices and cancel. The app never sees
  a card. Picking a plan during the free trial carries the trial's days
  over (`trial_end`), so the first payment comes when the trial ends
  (only with more than 2 days left, Stripe's minimum).
- **Coming back:** Stripe returns to `/plan?plan=welcome` (paid),
  `/plan?plan=not-now` (left checkout) or `/plan?plan=back` (billing page).
  The page calls `POST /api/billing/sync`, which reads the person's
  subscription from Stripe and records it at once, so the new plan shows
  without waiting for the webhook.
- **Stripe tells the app:** `POST /api/billing/webhook`. The message is
  checked against the signing secret, then the customer's subscriptions
  are read fresh from Stripe and saved with `billing_apply()`.
- **The local app** (on the photographer's Mac) has no accounts or
  billing: it is always Studio, with nothing counted.

## Tester accounts

A tester gets **everything in Studio with a much bigger allowance**, so they
can test the whole app without hitting a limit, and pays nothing. Settings,
Plan shows "Studio" with a "Tester" badge. Migration
`20261209000000_testers.sql` (run it after `20261207000000_plans.sql` and
`20261208000000_review_links.sql`).

| | Studio | Tester |
| --- | --- | --- |
| Shoots (rolling 30 days) | 300 | 1,000 |
| AI requests a day | 200 | 600 |
| AI requests at once | 2 | 3 |
| Client voices | 25 | 50 |

To make someone a tester, either:

- **From your computer** (adds the account too if it doesn't exist; uses
  `SUPABASE_SECRET_KEY` in `.env.local`):
  `npm run accounts -- tester person@studio.com`, and
  `npm run accounts -- untester person@studio.com` to stop.
- **In the Supabase SQL editor** (the account must exist: they signed in
  once, or you ran `npm run accounts -- add <email>`):
  `select public.make_tester('person@studio.com');`, and
  `select public.make_tester('person@studio.com', false);` to stop.

Becoming a tester replaces any Creator or Studio gift; stopping clears the
grant, so they fall back to what they pay for, their trial, or Free. A
tester who also pays still sees "Tester" (cancel their Stripe subscription
if they shouldn't be charged).

The site-wide ceiling still applies to everyone together:
`ai_limits.calls_per_day_total` (400 AI requests a day across all accounts
when first set up). Raise it while several people are testing hard:

```sql
update public.ai_limits set calls_per_day_total = 1500;
-- Change the tester allowance itself:
update public.plan_limits set ai_calls_per_day = 1000 where plan = 'tester';
```

## Studio features

- **Client voices** (`src/lib/clientVoices.ts`). On New shoot, "A client"
  then "In their voice" writes the posts as the client, for the client's
  own accounts. Each client voice is a creator marked `client`, with its
  own brand voice and learning, taught on Teach me (`/learning?creator=<id>`,
  switched with the chips under the title). The AI is told whose account
  the posts go on (`whoseAccountSection()`). At most `clientVoices` per plan
  (25 on Studio); a voice with no shoots can be removed on Teach me. After
  a downgrade the voices stay, but new drafts for their shoots need Studio.
- **Client review links** (`src/lib/review.ts`, `src/lib/reviewServer.ts`,
  migration `20261208000000_review_links.sql`). On a shoot, "Share for
  review" makes a link (`/approve?t=…`) the photographer sends to their
  client. The client sees each post as it was when shared (a snapshot, with
  photo links that expire with it), approves it or asks for a change, and
  needs no account. Answers show under Client review on the shoot, and a
  request for changes can go straight to "Rewrite with this note". Links
  work for 14 days; sharing again or deleting the shoot switches the old
  one off. Only a hash of the link's token is stored. The plan is checked
  in the database (`create_review_link()`), and the client's page reads and
  answers through `open_review_link()` / `answer_review_link()`, which need
  `CC_DEMO_KEY`. A link takes at most 60 answers, and an account can make 50
  links a day.
- **Week planner** (`src/lib/weekPlan.ts`, `src/lib/weekPlanServer.ts`,
  `POST /api/projects/<id>/week`). One shoot becomes a week of posts across
  the photographer's platforms, plus TikTok and the blog when written. The
  schedule follows plain rules, with no AI: the main post opens day one,
  the blog goes out on day two, LinkedIn only on weekdays, at most 12 posts
  a week and 3 a day, no channel twice in a day, good times of day for
  each channel, and photos that rotate so the days look different. Then
  one AI call (kind `week`, counted like any draft) writes each post's
  angle and words in the creator's voice and may pick better photos. Saved
  on the shoot as `weekPlan`; each post's words can be edited and copied.
  **Put my week on the calendar** hands every post to the Calendar
  (`POST /api/schedule/week`): connected accounts ask first (or post on
  their own), and TikTok, the blog and unconnected accounts come back at
  their time with the photos and words to post by hand
  (docs/publishing.md, "Ask first, by hand, and notifications").
- **Monthly report** (`src/lib/monthlyReport.ts`, `src/lib/monthlyReportServer.ts`,
  `GET /api/report`, page `/report`, in the account menu). A month read
  back from what the photographer already did, with no AI call: posts
  approved (and against the month before), how many went out as first
  written, writing time saved (an estimate: 20 minutes a caption, 30 a
  TikTok, 60 a blog post), rewrites asked for, the words that kept coming
  back in approved posts (names and venues left out), the words they
  brought in or took out when editing, what they asked to change most
  (grouped when said again in other words), the tones they said yes or no
  to, and what the companion learned. One report for the photographer and
  one per client voice. Months start at the photographer's local midnight.

## Setting up Stripe (test mode first)

Do all of this in a **sandbox** first (Stripe dashboard, account menu,
"Create sandbox"), then repeat it in live mode when going public.

1. **Products and prices.** Product catalog, Add product, twice:
   - "Creator", recurring prices **$20 / month** with lookup key
     `creator_monthly` and **$200 / year** with lookup key `creator_yearly`.
   - "Studio", recurring prices **$40 / month** with lookup key
     `studio_monthly` and **$400 / year** with lookup key `studio_yearly`.

   The lookup key is under "Advanced" when adding a price. The app finds
   prices only by these keys, so a price can be changed later by making a
   new one and moving the key to it ("Transfer lookup key").

   **Prices changed on Dec 7, 2026** (Creator was $15/$144, Studio $39/$372).
   If you already made the old prices, add the four new ones and tick
   "Transfer lookup key" on each, then archive the old prices. People
   already paying keep their old price until they change plans.
2. **The billing page.** Settings, Billing, Customer portal: turn on
   "Customers can switch plans" with both products and all four prices,
   cancellations ("at end of billing period"), payment methods and invoice
   history. Set the business name and the link to
   `https://<your domain>/privacy`.
3. **A key for the app.** Developers, API keys, Create restricted key, with
   **Write** on: Customers, Checkout Sessions, Customer portal,
   Subscriptions; **Read** on: Prices, Products, Balance (Balance is for
   the admin board's Revenue section). Nothing else. Put it in
   Vercel as `STRIPE_SECRET_KEY` (it starts `rk_test_`).
4. **The webhook.** Developers, Webhooks, Add destination: endpoint
   `https://<your domain>/api/billing/webhook`, events
   `checkout.session.completed`, `customer.subscription.created`,
   `customer.subscription.updated`, `customer.subscription.deleted`,
   `customer.subscription.paused`, `customer.subscription.resumed`,
   `invoice.paid`, `invoice.payment_failed`. Copy its signing secret into
   Vercel as `STRIPE_WEBHOOK_SECRET` (`whsec_...`).
5. **The database.** Apply `20261207000000_plans.sql` in the SQL editor.
   It uses the same `CC_DEMO_KEY` as client review links, so that must be set
   too (docs/deployment.md, section 2).
6. **Early-access discount (optional).** Product catalog, Coupons: 30% off,
   duration "repeating", 12 months. Add a promotion code, e.g. `EARLY30`,
   and send it with invitations. Checkout has a box for codes.
7. **Try it.** Sign in, open the account menu, Plan, pick Creator. Pay
   with the test card `4242 4242 4242 4242`, any future date, any CVC.
   Back on the Plan page the plan says Creator. Open "Manage billing" and
   switch to Studio, then cancel, and watch the plan follow. The card
   `4000 0000 0000 0341` attaches but fails on the next payment, to see a
   failed payment.

### Going live

Live mode is a separate copy of everything above: products, keys, webhook
and portal don't carry over from the sandbox.

1. In live mode (the dashboard's test-mode switch off), make the products
   and four prices again, or use "Copy to live mode" on each product. Check
   every live price shows its **lookup key** (open the price, Advanced).
   Admin, Setup, "Buying a plan" names any key that's missing.
2. Set up the customer portal again in live mode (step 2).
3. Make a live restricted key (`rk_live_...`) with the same permissions as
   step 3 and put it in Vercel as `STRIPE_SECRET_KEY`.
4. Add the webhook again in live mode with all 8 events (if
   `customer.subscription.resumed` isn't in the picker, add the rest) and
   put **its** signing secret in Vercel as `STRIPE_WEBHOOK_SECRET`. The
   sandbox's `whsec_` doesn't work for live events.
5. Redeploy (Deployments, the newest, "…", Redeploy) so the new values load.
6. Anyone who checked out in the sandbox (you, testers) has a test
   customer on their account that live Stripe doesn't know. Checkout then
   says their billing needs a reset and emails you the one line of SQL that
   clears that person. Or, **before anyone has paid in live mode**, clear
   everyone at once in Supabase's SQL editor:

   ```sql
   update public.subscriptions set stripe_customer_id = null, stripe_subscription_id = null, plan = 'free', status = 'none', billing_interval = null, current_period_end = null, cancel_at_period_end = false
   where stripe_customer_id is not null;
   ```

7. Try it with a **real card**. Test cards like `4242 4242 4242 4242` are
   declined in live mode. Afterwards cancel the subscription (Customers,
   you, Subscriptions, Cancel, Immediately) and refund the payment
   (Payments, the payment, Refund). Stripe keeps its fee.

Vercel settings, all together:

| Name | What | Needed |
| --- | --- | --- |
| `STRIPE_SECRET_KEY` | the restricted key from step 3 (`rk_test_...`, later `rk_live_...`) | yes |
| `STRIPE_WEBHOOK_SECRET` | the webhook's signing secret from step 4 (`whsec_...`) | yes |
| `CC_DEMO_KEY` | the server's key, already used by review links (docs/deployment.md) | yes |
| `CC_SITE_URL` | `https://creative-companion.app`, where Stripe sends people back | recommended |

Redeploy after setting them. Until all three needed ones are set (and the
plans migration is applied), the app still works: plans and limits apply,
and the Plan page and upgrade sheet say paid plans open soon instead of
offering to pay.

**Sales tax** is not switched on. Decide before going live whether to use
Stripe Tax: it needs a registration in each place you collect, or it
collects nothing while looking switched on.

## Useful SQL

```sql
-- Someone's plan, as the app sees it (run as them, or read the row):
select * from public.subscriptions where user_id = '<id>';

-- Make someone a tester (see "Tester accounts"), or stop:
select public.make_tester('person@studio.com');
select public.make_tester('person@studio.com', false);

-- Give someone Studio for free, or take it back:
update public.subscriptions set granted_plan = 'studio' where user_id = '<id>';
update public.subscriptions set granted_plan = null where user_id = '<id>';

-- Change an allowance (keep src/lib/plans.ts in step, it's what pages show):
update public.plan_limits set shoots_per_month = 5 where plan = 'free';
```
