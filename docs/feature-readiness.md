# Features that wait for setup

**The rule:** people never see a feature until it works end to end,
including every step only the founder can take (a database migration, a
key on Vercel, a platform approving the app, sending out a new plugin).
Until then it isn't there at all: no button, no menu item, no plan line,
no "coming soon". A feature that half works is worse than one that isn't
there yet.

The live list is on the admin board, **Setup** section (`/admin`, last
tab). It checks each feature for real and lists what's still to do, said
as the screens and buttons to press (Vercel, Supabase, Stripe); after
doing a step, press **Check again**. It works even before the admin
board's own migration is run.

## What waits, and what turns it on

| Feature | What people see once it's on | What turns it on |
| --- | --- | --- |
| Client review links | Share for review on a shoot (Studio), its Plan line | `CC_DEMO_KEY` on Vercel with its hash saved in the database; migrations `20261206000000_public_site` and `20261208000000_review_links`. Checked by opening a made-up link the way a client would |
| Kind words and quote posts | After a client approves everything: kind words, the Google review ask, Make a quote post | Review links on, and migration `20261219000000_testimonials` (run it again if you ran it before Dec 8: it now also tells the app it's done) |
| Connect Lightroom or Resolve with a code | Settings > Export from > Connect | `SUPABASE_SECRET_KEY` and `CC_DEMO_KEY`, migration `20261214000000_connect_codes`, and once people have plugin 1.1 and the new Resolve script, `CC_PLUGIN_CONNECT=on` |
| Buying a plan | Upgrade and Subscribe buttons (until then: "Paid plans open soon") | `STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET`, `CC_DEMO_KEY`, migration `20261207000000_plans`, and active Stripe prices with lookup keys `creator_monthly`, `creator_yearly`, `studio_monthly`, `studio_yearly` |
| Planned posts and reminders | Remind me / Schedule under a post, the week planner, Calendar in the menu | Migrations `20261210000000_publishing` and `20261213000000_approve_to_post`, `CRON_SECRET` (Vercel's every-minute job in `vercel.json` sends it), `CC_DEMO_KEY` matching its hash in the database (the job reaches everyone's due posts with it), and email set up |
| Pinterest and Google Business Profile on the calendar | Reminders and week plans for those posts (their drafts need nothing) | Planned posts on, and migration `20261218000000_pinterest_google` (run it again if you ran it before Dec 8) |
| Notifications on this device | Notify me on this device | Planned posts on, and `CC_PUSH_PUBLIC_KEY`, `CC_PUSH_PRIVATE_KEY` |
| Sign in with Apple / Google | The buttons on the sign-in page | `CC_SIGN_IN_WITH=apple,google` and the provider turned on in Supabase (docs/sign-in-options.md) |
| Passkeys | Sign in with a passkey; Passkeys in Settings | `CC_PASSKEYS=on` |
| Ask for access | Ask for access on the sign-in page | `CC_DEMO_KEY`, migration `20261216000000_invites` |
| Invite codes | I have an invite code, on the sign-in page | That, plus `SUPABASE_SECRET_KEY` |
| Early access list | The email box on the landing page | `CC_DEMO_KEY`, migration `20261206000000_public_site` |
| Feedback button | Feedback in the top bar | Email set up (`RESEND_API_KEY`, `CC_EMAIL_FROM`, `CC_FOUNDER_EMAIL`) or migration `20261215000000_admin_board` |
| Post for you, per platform | The platform in Settings > Connected accounts | `NEXT_PUBLIC_CC_DIRECT_POSTING=on` (once platforms approve the app), migration `20261210000000_publishing`, and that platform's app id and secret, added only after it approves the app (docs/publishing.md) |

A new setting on Vercel only reaches the site after a redeploy.

**Needs nothing:** Start from a client gallery (New shoot). People paste
their Pixieset, Pic-Time or ShootProof link and add the photos they
download, as a ZIP or straight from the camera roll. The app never
connects to the gallery service, so there's nothing to set up on either
side.

## In the code

- `src/lib/readiness.ts` names the features (pure, shared).
- `src/lib/readinessServer.ts` checks them: settings, a table or a
  `cc_ready_*` function a migration adds, and the outside service itself.
  Answers are kept for a minute per server.
- The browser asks `GET /api/features` through `useFeature(id)`
  (`src/lib/useFeatures.ts`). Unknown counts as off. Signed-out pages
  (sign-in, landing, a client's review page) get the answer from the
  server instead.
- The server checks `featureOn(id)` before doing the thing, too, not only
  the page before showing it.

**Adding a feature that needs a setup step:** add its id to
`READY_FEATURES`, its checks to `SPECS` in `readinessServer.ts`, a row to
the table above, and hide every place it shows with `useFeature` (or
`featuresOn()` on a server page) and an entrance transition (`cc-rise`,
`cc-appear`). A migration that only changes existing tables ends with a
`cc_ready_<name>()` function, so the app can tell it was run.
