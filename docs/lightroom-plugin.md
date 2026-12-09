# The Lightroom Classic plugin

Lets Creative Companion follow an editing session in Lightroom Classic
(phase 2 of `docs/companion-plan.md`). No secrets in this file.

## What it does

- **Nothing until you start a session.** File > Plug-in Extras > Creative
  Companion > Start session… asks which wedding (or makes a new one named
  after the folder or collection). Stop session ends it.
- **While a session runs** it checks once a second which photo is selected,
  and every ten seconds sends, for each photo touched: rating, pick or reject,
  colour label, keywords, caption, title, a few words about the edit
  ("brighter, cropped") and seconds spent.
- **Copies of the best photos:** picks and 4-5 star photos are exported by
  Lightroom as JPEGs (1568 px, plus a 640 px thumbnail) without location or
  face data, and uploaded to the wedding, up to 12 per wedding. Each is tagged
  with Lightroom's id, so it is never added twice. RAW files are never sent.
- **In the companion** the wedding (and its card on the home screen) shows "Connected to Lightroom"
  and refreshes every 10 seconds while the session runs. The
  photographer's captions, titles and keywords count as material to write
  from; ratings and picks tell the AI which photos mattered. Edit details and
  time spent are not sent to the AI.
- **When the session stops** the companion writes the posts right away
  (story, then the posts you usually make), moves your best-marked photo
  to the front as the cover, and Home asks for your yes
  (`src/lib/exportDrafts.ts`). Settings > Connections > When an export
  arrives turns this off. The Resolve script's send works the same way.

## Install (once)

1. `npm run plugin:package` makes `creative-companion-lightroom-<commit>.zip`.
2. Unzip it. Keep the `CreativeCompanion.lrplugin` folder somewhere it will
   stay (for example Documents).
3. Lightroom Classic: File > Plug-in Manager > Add > choose the
   `CreativeCompanion.lrplugin` folder > Done.
4. File > Plug-in Extras > Creative Companion > Sign in… Already signed in
   to the app? Settings > Export from > Connect Lightroom or Resolve shows a
   code (like KMTR-QWHX): type it here and you're done, no email. Otherwise
   enter the email you were invited with, then the code from the email.

For a local tester build, set the companion address in Plug-in Manager to
`http://localhost:3000`; no sign-in is needed there.

## Before the first use (founder, once)

The sign-in email must include the code. In Supabase: Authentication >
Emails > Templates > Magic Link, add this line under the link (done on
the live project, 2026-11-25):

    Or enter this code in Lightroom: {{ .Token }}

## How sign-in works

Two ways in, from the same box (a code has no "@"):

- **Connect code from the app** (plugin 1.1+): Settings > Export from >
  Connect makes an 8-letter code (`POST /api/plugin/connect`), kept in the
  database only as its sha256, working once and for 10 minutes
  (`supabase/migrations/20261214000000_connect_codes.sql`). The plugin
  trades it at `/api/plugin/redeem`, which uses the code up first, then
  makes a one-time sign-in link for its owner with Supabase's secret key
  (never emailed) and swaps it for the plugin's own login
  (`src/lib/connectServer.ts`, the only file that reads the key). Tries are
  capped per address. Settings watches the code and says "Lightroom is
  connected" once it's used. Without `SUPABASE_SECRET_KEY` on the server,
  Settings says to use the email instead.
- **Emailed code**: the same code as the website (`/api/auth/sign-in`, then
  `/api/plugin/verify`).

Either way the plugin gets the same kind of login a browser holds in
cookies. It keeps it in Lightroom's password store
and renews it through `/api/plugin/refresh`. Every request carries it as
`Authorization: Bearer`, is checked with Supabase, and reaches the database
as that user, so row-level security applies exactly as for the website. The
secret key is never involved in those requests. Sign out (`/api/plugin/sign-out`) ends the login
on the server.

## Not yet verified

The plugin has only been checked for valid Lua and against the server with
a script. It has not run inside Lightroom Classic. First run: install it on a
Mac with Lightroom Classic, sign in, start a session on a test wedding, rate
and flag a few photos, then check the companion.
