# V1 release progress

The working record for finishing V1. Update it at each milestone so the next
session can continue from here. No secrets in this file.

Last updated: 2026-11-23

## Plan

- **Stage A, local tester build:** 1–3 trusted testers on their own Macs.
- **Stage B, hosted V1:** 10–20 trial users. Supabase magic-link sign-in,
  Vercel Pro (about $20/month, only once approved), Supabase free tier, one
  JSON document per project, photos in a private bucket, ElevenLabs for
  hosted transcription.
  - B1: storage interface
  - B2: Supabase persistence
  - B3: auth
  - B4: usage limits and reliability
  - B5: deployment

## Branches and PRs

| Step | Branch | PR | State |
| --- | --- | --- | --- |
| Stage A | `release/tester-build` | #29 → `main` | **Merged 2026-11-23** |
| B1 | `release/b1-storage` | #30 → `main` | **Merged 2026-11-23** |
| Env template | `chore/env-supabase` | #28 → `main` | **Merged** (came in with B2) |
| B2 | `release/b2-supabase` | #31 → `main` | **Merged 2026-11-23**; migration live |
| This file | `docs/release-progress` | see PR list | Docs only |

All code PRs so far are merged. Next up: B3.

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
- **Pinned dependencies:** `@supabase/supabase-js` 2.119.0 and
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

- **B2:** done. Merged, and the migration is live. On `main` after the
  merge: 166 tests pass (6 live tests skipped by default), and the live
  tests pass 6/6.
- **B3, auth:**
  - Magic links via `@supabase/ssr` cookies.
  - In `handle()`: validate the session server-side with `auth.getUser()`,
    then build a per-request `SupabaseStorage` with that user's token and
    run the route inside `runWithStorage()`.
  - Sign-in page, sign-out, a 401 shown in the UI.
  - Account deletion that also removes the user's bucket objects.
  - `CC_ALLOWED_HOSTS` for the Vercel domain.
  - Test with two accounts.
- **B4, usage and reliability:**
  - A usage table that only the server writes, with per-user daily limits
    reserved before the AI call so concurrent requests count.
  - One expensive request at a time per user.
  - Size limits on request bodies.
  - Production error logging with no personal content.
  - A write version check if overlapping instance writes turn out to matter.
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
- Deleting an account does not remove its storage objects yet (B3).
