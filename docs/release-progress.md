# V1 release progress

The working record for finishing V1. Update it at each milestone so the next
session can continue from here. No secrets in this file.

Last updated: 2026-11-27 (post previews, #60–#61)

## Plan

- **Stage A, local tester build:** 1–3 trusted testers on their own Macs.
- **Stage B, hosted V1:** 10–20 trial users. Supabase magic-link sign-in,
  Vercel (planned Pro; running on Hobby for now, see Decisions), Supabase free tier, one
  JSON document per project, photos in a private bucket, ElevenLabs for
  hosted transcription.
  - B1: storage interface
  - B2: Supabase persistence
  - B3: auth
  - B4: usage limits and reliability
  - B5: deployment

## Since deploy (2026-11-25)

- PR #49 merged and deployed: "wedding" became "shoot" across the app, the Lightroom plugin and the Resolve script, and the AI prompts now fit any photo or video shoot. `e2e:hosted` 35/35 live afterwards.
- Brand: the founder chose **Framed Words** (neutral greys, one periwinkle accent for the companion, the corner-pair logo, Albert Sans) and the "middle ground" refinements. The brand guide is a Design System artifact kept outside the repo. It is being applied in three PRs:
  1. foundations (fonts, colours, corners, depth, buttons, logo, icons) — `release/brand-foundations`;
  2. the panel layout and wording (framed steps, folded story, companion line, tabs, menus, photo wording, session states, learning stages);
  3. interaction and motion (P/X keys, the motion moments).
  All three are merged and live: #50, #51 (carried to `main` by #52) and #53 (P/X keys and the motion moments), each followed by `e2e:hosted` 35/35 on 2026-11-26.
- Polish after the brand PRs, each merged, deployed and followed by `e2e:hosted` 35/35 live on 2026-11-26:
  - #54: the logo's F, focus shown by a border only, the story box re-measured, change animations slowed and played only once a screen has settled, tabs glide, the story unfolds.
  - #55: wording for one photographer working alone.
  - #56: motion everywhere. Page transitions (React view transitions), and things that open also close.
  - #57: solid surfaces again (the `surface` colour class had been missing since #50, so the top bar and menus were see-through), a quiet recording button, and nothing appearing or changing instantly.
  - #58: closing animations actually play. Each close now has its own keyframes, because switching to a reversed copy of the open's animation snapped shut. The `usePresence` hook no longer removes things the moment they close.
- Post previews, each merged, deployed and followed by `e2e:hosted` 35/35 live on 2026-11-27:
  - #60: the Post tab shows the social post as it would look once posted. The photographer picks Instagram, Facebook, X, Threads and/or LinkedIn; the choice is saved in their settings (`platforms`, per account when hosted). One preview shows at a time, with arrows and dots between them, and warnings when a caption is too long or X would drop photos beyond 4.
  - #61: each preview matches its platform more closely: the platform's own action icons, the ⋯ menu, the public globe, usernames where the platform shows them, LinkedIn's 4-tile photo grid and "…more", and Facebook's cut-off at about 477 characters.
  - Where each platform cuts a caption is an estimate (`src/lib/platforms.ts`); the platforms don't publish it and change it over time.
- Not yet checked by hand: reduced motion through the system setting, VoiceOver with lines split into words, the account menu's open and close on the live site, and saving the post platforms while signed in on the live site (`e2e:hosted` doesn't cover it).
- Running `e2e:hosted` against the live site needs `CC_E2E_BASE=https://creative-companion.app`; without it the script targets a local server on port 3921.
  No backend, AI, auth, storage or privacy changes. Fonts are self-hosted by `next/font`, so visitors' browsers never contact Google.

## Branches and PRs

| Step | Branch | PR | State |
| --- | --- | --- | --- |
| Stage A | `release/tester-build` | #29 → `main` | **Merged 2026-11-23** |
| B1 | `release/b1-storage` | #30 → `main` | **Merged 2026-11-23** |
| Env template | `chore/env-supabase` | #28 → `main` | **Merged** (came in with B2) |
| B2 | `release/b2-supabase` | #31 → `main` | **Merged 2026-11-23**; migration live |
| B3 | `release/b3-auth` | #33 → `main` | **Merged 2026-11-24** |
| B4 | `release/b4-limits` | #34 → `main` | **Merged 2026-11-24** |
| B5 prep | `release/b5-deploy` | #35 → `main` | **Merged 2026-11-24**. Nothing deployed |
| This file | `docs/release-progress` | #32 | Docs only |
| Deploy record | `docs/deploy-record` | this PR | Docs only |

All engineering PRs are merged. **The hosted version is deployed** at
`https://creative-companion.app` (Vercel Hobby, 2026-11-24), and the
automated live checks pass. See "Deployment" below. V1 is not released:
the hand checks and the UI pass come first, then inviting the first
photographer.

There is no CI. Every check below was run locally.

## Test evidence (2026-11-23)

- **Stage A:** typecheck, lint, 142/142 tests and the build pass.
  - A zip from `npm run tester:package`, unzipped into an empty folder, then
    `npm ci`, build and start on 127.0.0.1. Checked: home page 200,
    status `whisper`, create project, cross-site request refused, delete
    returns 200 then 404.
- **B1:** typecheck, lint, 144/144 tests and the build pass.
- **`main` after merging #29 and #30:** `npm ci`, typecheck, lint,
  148/148 tests and the build pass.
- **B2:** typecheck, lint, 161/161 tests and the build pass.
  - 11 RLS tests run the real migration in PGlite. They fail when the
    policies are weakened (mutation check: 6 of 11 fail).
- **B2 live (2026-11-23):** the migration was applied to the Supabase project
  via the SQL editor. `CC_LIVE_SUPABASE=1 npx vitest run
  tests/live-supabase.test.ts` (with `.env.local` loaded) passes 6/6 with two
  real throwaway accounts: isolation in both directions, signed-out callers
  get nothing, no public URLs, type and size limits, complete photo
  deletion. Checked in SQL afterwards: nothing left over, RLS on, 8
  policies present, `anon` has no grants.

- **B3 (2026-11-24):** typecheck, lint, 175 tests and the build pass.
  - Mutation check: switching off the sign-in check in `handle()` makes 2
    tests fail.
  - Live: `npm run e2e:hosted` against a production build with
    `CC_STORAGE=supabase` passes 23/23 with two real accounts and real
    sign-in links. That covers isolation, signed-out, tampered and
    cross-site refusal, a dead cookie after sign-out, and photo removal on
    delete.
  - The accounts script was tested live.

- **B4 (2026-11-24):** typecheck, lint, 198 tests and the build pass.
  - 8 PGlite tests cover the usage ledger and limits.
  - 15 app tests cover metering, refusals, size limits and logs.
  - Live, after the migration was applied: `live-supabase.test.ts` passes
    8/8. Of 6 simultaneous AI-call starts from one user, exactly 1
    started. Users cannot write the ledger or read the limits.
  - `e2e:hosted` passes 23/23.
  - Checked in SQL: limits 40/400/1/5 min, RLS on, no anon or
    authenticated write access.

- **B5 prep (2026-11-24):** typecheck, lint, 202 tests and the build pass.
  `e2e:hosted` passes 25/25, including the hosted settings and `/privacy`.

## Deployment (2026-11-24)

Set up by the founder, checked from here where possible:

| Item | State | How it was checked |
| --- | --- | --- |
| Domain `creative-companion.app` | Bought at Hostinger; DNS at Hostinger | Public DNS lookup |
| Email: Resend with custom SMTP in Supabase | Domain verified (DKIM, SPF via `send`/`rsend`, DMARC `p=none`) | A real sign-in email reached the founder's inbox (not spam) |
| Supabase: new sign-ups off | Done | `/auth/v1/settings` reports `disable_signup: true` |
| Supabase: magic-link template (`token_hash` style, plus the Lightroom code line `{{ .Token }}`) | Saved; code line added 2026-11-25 | Founder received a real email showing the code, and its link signed in (2026-11-25) |
| Supabase: Site URL and `/auth/confirm` redirect | Saved | `e2e:hosted` sign-in links work |
| Anthropic: Hosted ($50/month) and Testers ($20/month) workspaces, one key each | Done | Founder's screenshots |
| ElevenLabs: plan, key, training opt-out | Done | Screenshot: "Improve the models" is off |
| Vercel Hobby project, 8 environment variables | Deployed from `main` | Screenshot of the variable names; site reports hosted mode |
| Apex and `www` DNS pointed at Vercel | Valid configuration, HTTPS | Vercel dashboard; `curl` |

Live checks against `https://creative-companion.app`:
- `CC_E2E_BASE=https://creative-companion.app npm run e2e:hosted` passes
  **25/25**. Settings report ElevenLabs ready.
- Signed out, `/api/projects` returns 401. The `….vercel.app` address
  returns 403 (not in `CC_ALLOWED_HOSTS`).

Notes:
- The two `NEXT_PUBLIC_` variables were saved as type "Secret" on
  Vercel. They are public by design; the build still received them. If a
  later build loses them, re-add both as "Config".
- Variables apply to Production and Preview. Previews are harmless: their
  addresses are not in `CC_ALLOWED_HOSTS`, so their API refuses requests.
- Anthropic credit balance was about $5 at deploy time. Top it up before
  real use; spend limits are only a ceiling.

## Provider facts (checked 2026-11-24, from the providers' own docs)

- **Supabase email:** the built-in sender reaches only organisation members,
  at about 2 emails an hour. Custom SMTP is required for trial users.
- **Anthropic:** Claude Sonnet 5.5 is not a 30-day "Covered Model". Prompts
  and outputs are not retained by default, and not used for training
  without permission. Flagged content may be kept for up to 2 years.
- **ElevenLabs:** API deletion removes the audio and text from its
  database. Backups can keep copies for up to 30 days. Debugging and
  moderation logs may keep request data for an unstated period. Zero
  Retention Mode is enterprise-only and is not used.
- **Vercel:** 4.5 MB request body cap by default. Function time defaults
  to 300 s with fluid compute. Hobby is for non-commercial use only.

## Decisions

- **Tester API access:** one Anthropic Console workspace named "Testers",
  with its own monthly spend limit and one key per tester. Each key is
  revocable on its own, and the limit caps only that workspace. The key is
  sent separately from the zip, by password-manager share or in person.
  Never hand out the primary key. No proxy or other infrastructure needed.
- **Tester code delivery:** the repo is private, so testers get a zip from
  `npm run tester:package`. It contains committed files only and refuses
  if keys, data or node_modules would be included.
- **Hosted isolation:** the server talks to Supabase with the signed-in
  user's own token, not the secret key, so RLS enforces isolation. Code
  also filters by user id.
- **Fail closed:** `CC_STORAGE=supabase` refuses all data access unless
  the request runs inside `runWithStorage()`. B3 sets that in `handle()`
  in `src/lib/http.ts`, which every API route already uses. Pages read
  nothing from storage directly.
- **One table in B2.** The usage ledger for B4 gets its own migration,
  and users must not be able to write to it directly.
- **AI limits (B4):** 40 calls per user and 400 site-wide per rolling 24
  hours, and one running call per user. Change them in the SQL editor:
  `update public.ai_limits set ...`. Failed calls count, because a refund
  would be callable by the user. The check sits in `getProvider()` and
  `getTranscriptionProvider()`, and fails closed.
- **Invite-only accounts:** the app never creates accounts. Add people with
  `npm run accounts -- add <email>`. Sign-in replies are the same for
  unknown addresses.
- **No proxy file:** every page loads its data through the API, and
  `handle()` checks the session on each API request with `getUser()`.
- **Sign-in links:** `/auth/confirm` accepts `?code=` (Supabase's default
  template; open the link in the same browser) and `?token_hash=` (the
  recommended template; works in any browser). Its redirect is relative,
  so it never changes host.
- **Hosting on Vercel Hobby, for now (founder's decision, 2026-11-24).**
  Pro was not available. With one photographer using it for free, the
  founder judged the trial non-commercial. Vercel's terms limit Hobby to
  non-commercial use and let Vercel end Hobby projects without notice; all
  data is in Supabase, so nothing would be lost. Move to Pro before
  charging anyone or widening the trial. Render (about $7/month) was the
  best-fitting alternative; Fly.io and Railway reportedly cut off requests
  silent for 60 seconds, which breaks draft generation as built.
- **Hosted, not Stage A, for the first photographer:** they are not
  comfortable with Terminal, which Stage A needs.
- **Pinned dependencies:** `@supabase/ssr` 0.12.7; `@supabase/supabase-js` 2.119.0 and
  `@electric-sql/pglite` 0.5.16 (test only).

## Stage A: what is left before testers

1. Done: #29 merged into `main`.
2. Founder: create the Testers workspace, its spend limit and one key per
   tester in the Anthropic Console.
3. Founder: check Anthropic's current API retention and training terms.
   The README tells testers to check them, but they have not been verified.
   Confirm the tester is comfortable with client photos going to Anthropic.
4. On the tester's Mac, run `docs/tester-acceptance.md`. Not yet verified:
   - Homebrew, the Whisper download and microphone permission on a fresh Mac
   - real Anthropic generation on that machine
   - HEIC photos are not supported (documented)
5. Stage A is ready only when step 4 passes.

## Stage B: next steps

Now (after the deploy):
1. Founder: top up Anthropic credit.
2. Founder, signed in as themself on the live site: the hand checks in
   `docs/deployment.md` section 6 (sign-in on phone and laptop, a voice
   note, one real generation, sign out and in, delete, double-click
   generate).
3. UI polish pass, reviewed on the live site: first-visit guidance, plain
   wording, phone layout, waiting states, errors. Known item: the
   "only answers requests … on this computer" error and other local
   wording read oddly on the website.
4. Invite the photographer: `npm run accounts -- add <email>`.

History:

- **B2:** done. Merged, and the migration is live. On `main` after the
  merge: 166 tests pass (6 live tests skipped by default), and the live
  tests pass 6/6.
- **B3:** done. On `main` after the merge: 175 tests pass,
  `e2e:hosted` passes 23/23, and the live storage tests pass 6/6.
- **B4:** done. On `main` after the merge: 198 tests pass, `e2e:hosted`
  passes 23/23, and the live tests pass 8/8.
- **B5:** prep merged. On `main`: 202 tests pass, `e2e:hosted` passes
  25/25, and the live tests pass 8/8. Deployment waits on the approvals in
  `docs/deployment.md`.
- **B5, Supabase configuration (needs approval):**
  - Turn off "Allow new users to sign up".
  - Set the Site URL and the redirect URL `https://<site>/auth/confirm`.
  - Custom SMTP for sign-in emails: check the limits of the built-in email.
  - Optionally switch the magic-link template to the `token_hash` style.
  - Rewrite the home-page privacy text for hosted use. It currently says
    "stored on this computer".
- **B5, recommended:** a separate Anthropic workspace and key for the hosted
  app, with its own monthly spend limit.
- **B5, deploy:**
  - Vercel environment variables.
  - Supabase auth redirect URLs.
  - ElevenLabs hosted transcription, with `CC_CLOUD_TRANSCRIPTION=on`.
  - Final privacy text: verify ElevenLabs and Anthropic retention first.
    Do not claim zero retention.
  - The end-to-end checklist.

## Known risks

- **Supabase's CDN serves deleted or replaced photos from cache** (found
  live). The app avoids it by sending a fresh `cacheNonce` on every read.
  Any future signed-URL photo delivery must handle it too.
- The secret key has no grant on `documents`: this project does not
  auto-grant new tables to `service_role`. Admin tasks on that table use
  the SQL editor, or need an explicit grant.

- A signed-in user can edit their own rows directly with the publishable
  key, bypassing app validation. The impact stays within their own data,
  up to 1 MB per document.
- Writes to one project from two server instances could overlap. The window
  is milliseconds, because AI calls happen outside the write.
- Deleting an account in the Supabase dashboard does not remove its
  photos. Use `npm run accounts -- remove`, which does.
