# Publish for you: setup

Studio's "Publish for you" connects a person's social accounts once, then
posts approved posts at the time they pick (the **Calendar**, `/calendar`).
The code for every platform (the six social ones, Pinterest and Google Business Profile) is in `src/lib/social/`. What's left is
**registering the app with each platform**, which only the founder can do,
because each platform wants a company behind the app, a privacy policy and,
for some, a review of how the app uses their API.

**Switched off for now.** Until the platforms approve the app, direct
posting is hidden behind `NEXT_PUBLIC_CC_DIRECT_POSTING` (see
`src/lib/social/directPosting.ts`). While it's off:

- every "Post to <platform>" button copies the caption and opens the
  phone's share sheet with the photos and videos (on a computer, it saves
  them and opens the platform's site): `handOffPost` in `src/lib/shareToApp.ts`;
- "Post it for me" becomes "Remind me to post it", and the week planner
  puts every post on the Calendar to post by hand. At its time, the push
  notification and email lead to the post on the Calendar, with the same
  Post button;
- connected accounts (Settings, the dot on the account picture), Replies
  and Results are hidden, and connecting is refused by the server.

Set `NEXT_PUBLIC_CC_DIRECT_POSTING=on` (locally and on Vercel, then
redeploy) to bring it all back. Tests that cover direct posting switch it
on themselves.

Results and the Home numbers also wait for `NEXT_PUBLIC_CC_ANALYTICS=on`
(`src/lib/showAnalytics.ts`), which also hides the Monthly report: the
analytics are off for now while how they should work is settled.

Nothing here is needed to try it: run the app with `CC_SOCIAL=mock` and
every platform connects at once and "posts" without reaching anyone.

**Bluesky works with no setup.** People connect it with an app password.

## How it works

| Piece | Where |
| --- | --- |
| Which platforms, what each allows, limits | `src/lib/social/accounts.ts` |
| Each platform's API (connect, renew sign-in, post) | `src/lib/social/providers/*.ts` |
| Sealing sign-ins before they're stored (AES-256-GCM) | `src/lib/social/seal.ts` |
| Where accounts and the calendar are kept | `src/lib/social/store.ts`, `supabase/migrations/20261210000000_publishing.sql` |
| Connecting, scheduling, sending what's due | `src/lib/social/publishServer.ts` |
| Telling people a post is ready (notification and email) | `src/lib/social/notify.ts`, `public/sw.js`, `src/lib/pushClient.ts` |
| Routes | `/api/social` (accounts), `/api/social/connect/<platform>`, `/api/social/callback/<platform>`, `/api/schedule`, `/api/schedule/week`, `/api/schedule/<id>` (move, edit, Post it, I posted it), `/api/schedule/<id>/photos/<n>`, `/api/schedule/waiting`, `/api/push`, `/api/publish/run` |
| Screens | Settings, Connected accounts (`ConnectedAccounts.tsx`); "Post it for me" under an approved post (`SchedulePost.tsx`); the week planner on a shoot (`WeekPlanner.tsx`); the Calendar (`CalendarView.tsx`, `ReadyPostCard.tsx`) |

When someone schedules a post, their browser crops each photo exactly as
previewed, shrinks it to 2048 px and under 1 MB (Bluesky's limit; every
other platform takes that size), and uploads it next to the shoot's photos
(`uploads/<shoot>/out/`). The server keeps a private link to each photo that
lasts until a week after the post's time, because Instagram and Threads
fetch photos by link. Moving a post renews the links.

Every minute a scheduled job calls `/api/publish/run`, which claims up to 5
due posts (the database marks each one as being sent, so two runs never
send the same post), renews any sign-in that's close to expiring, and posts.
A platform that's busy is tried again after 5 and then 15 minutes; anything
else is marked "Didn't go out" with the reason in plain words, at the top of
the Calendar. A post the server stopped halfway through is never re-sent on
its own (it might have gone out): after 10 minutes it asks the person to
check.

## 1. Server settings (Vercel)

| Name | Value |
| --- | --- |
| `CC_SOCIAL_KEY` | a long random string: `openssl rand -hex 32`. Seals every connected account's sign-in. **Never change it** once people have connected, or they'll all have to connect again |
| `CC_CRON_SECRET` | another long random string: `openssl rand -hex 32`. The scheduled job sends it to prove it's allowed to run publishing |
| `CC_SITE_URL` | already set (`https://creative-companion.app`). The platforms send people back to `<CC_SITE_URL>/api/social/callback/<platform>` |
| `CC_DEMO_KEY` | already set. Publishing uses it to reach everyone's due posts |

Then add each platform's app id and secret as you register it (below).

## 2. The database

In the Supabase SQL editor, run
`supabase/migrations/20261210000000_publishing.sql` (after the plans,
testers and public site migrations), then
`supabase/migrations/20261211000000_post_results.sql` (learning from
results), then `supabase/migrations/20261213000000_approve_to_post.sql`
(posts that ask first, posts by hand, notifications), then
`supabase/migrations/20261218000000_pinterest_google.sql` (Pinterest and
Google Business Profile).

## 3. The every-minute job

Vercel's Hobby plan only runs its own scheduled jobs once a day, so the job
runs in Supabase instead (free on every plan):

1. Supabase dashboard, **Integrations**: enable **Cron** (`pg_cron`) and
   **pg_net**.
2. In the SQL editor, with your secret in place of `<CC_CRON_SECRET>`:

   ```sql
   select cron.schedule(
     'publish-due-posts',
     '* * * * *',
     $$
     select net.http_post(
       url := 'https://creative-companion.app/api/publish/run',
       headers := jsonb_build_object('Authorization', 'Bearer <CC_CRON_SECRET>'),
       timeout_milliseconds := 60000
     );
     $$
   );
   ```

3. Check it: Integrations, Cron, Jobs, `publish-due-posts` should show a
   run every minute with status 200.

To stop it: `select cron.unschedule('publish-due-posts');`

**Later option, now that Vercel is on Pro:** Vercel's own cron can run the
job every minute instead. The route already answers Vercel's GET call.
To switch, in this order, so posts never get two callers or none:
1. In Vercel, add `CRON_SECRET` (Production) with the same value as
   `CC_CRON_SECRET`; Vercel sends it as `Authorization: Bearer ...`.
2. Add `"crons": [{ "path": "/api/publish/run", "schedule": "* * * * *" }]`
   to `vercel.json` and merge. (Hobby refuses to deploy an every-minute
   cron, so this only works while on Pro.)
3. Once Vercel's Cron Jobs page shows runs with status 200, run
   `select cron.unschedule('publish-due-posts');` in Supabase.
Two callers for a minute or two is safe: each due post is claimed once.

## 4. Registering with each platform

Each section ends with the names to put in Vercel. Use these exact
**redirect URIs** (one per platform):

```
https://creative-companion.app/api/social/callback/instagram
https://creative-companion.app/api/social/callback/facebook
https://creative-companion.app/api/social/callback/threads
https://creative-companion.app/api/social/callback/linkedin
https://creative-companion.app/api/social/callback/x
```

Every platform asks for a **privacy policy URL** (use
`https://creative-companion.app/privacy`), an **app icon**, and often a
**data deletion URL** or instructions (say: "Disconnect in Settings,
Connected accounts, or delete your account; we delete the connection
immediately").

### Meta: Instagram, Facebook and Threads

One Meta developer account covers all three. Make **one app per
platform** (Meta doesn't let the Threads use case share an app, and
separate apps keep each review small): go to
[developers.facebook.com](https://developers.facebook.com), **My Apps**,
**Create App**, pick the use case named below, and repeat for the next.

**You can connect your own accounts the same day, before any review.**
While the app is in Development mode, anyone with a role on it can use
every permission below:

- Your Facebook account is already the app's Admin, so Facebook Pages
  you manage connect straight away.
- Instagram: **App roles, Roles, Add people, Instagram Tester**, type your
  Instagram username, then accept on Instagram (web: Settings, **Apps and
  websites**, **Tester invites**, Accept).
- Threads: **App roles, Roles, Add people, Threads Tester**, then accept in
  the Threads app (Settings, Account, **Website permissions**, Invites).

Everyone else (your customers) needs **App Review** for each permission
below, with a short screen recording of the app using it, plus **Business
Verification** of your business in Meta's Business settings. Then switch
the app to **Live**. Plan on one to three weeks.

**Instagram** (use case "Manage messaging and content on Instagram", the
"Instagram API with Instagram Login"; no Facebook Page needed):
- API setup with Instagram login: add the redirect URI above under
  **Business login settings, OAuth redirect URIs**.
- Permissions to request in review: `instagram_business_basic`,
  `instagram_business_content_publish`,
  `instagram_business_manage_comments`,
  `instagram_business_manage_messages`,
  `instagram_business_manage_insights`.
- Vercel: `INSTAGRAM_APP_ID` = the **Instagram app ID**,
  `INSTAGRAM_APP_SECRET` = the **Instagram app secret** (both on that
  page, not the Meta app's own id).
- Accounts must be Instagram **professional** accounts (Business or
  Creator; switching is free in the Instagram app).

**Facebook Pages** (use case "Manage everything on your Page"):
- Facebook Login for Business, Settings: add the redirect URI above under
  **Valid OAuth Redirect URIs**.
- Permissions: `pages_show_list`, `pages_manage_posts`,
  `pages_read_engagement`, `pages_read_user_content`,
  `pages_manage_engagement`, `pages_messaging`, `read_insights`.
- Vercel: `FACEBOOK_APP_ID` and `FACEBOOK_APP_SECRET` (App settings,
  Basic).
- Meta only lets apps post to **Pages**, never personal profiles.

**Threads** (use case "Access the Threads API"):
- Add the redirect URI above under **Redirect Callback URLs**, plus an
  uninstall and a delete callback (both can be
  `https://creative-companion.app/privacy` until they're built).
- Permissions: `threads_basic`, `threads_content_publish`,
  `threads_read_replies`, `threads_manage_replies`,
  `threads_manage_insights`.
- Vercel: `THREADS_APP_ID` and `THREADS_APP_SECRET` (the **Threads app**
  id and secret on the use case's settings page).

The app uses Graph API **v26.0**. Meta supports each version for about two
years; to move to a newer one later, set `META_GRAPH_VERSION` (for example
`v27.0`).

### LinkedIn

1. [linkedin.com/developers/apps](https://www.linkedin.com/developers/apps),
   **Create app**. It must be linked to a **LinkedIn Company Page** (make
   one for Creative Companion if needed; the Page admin approves the link).
2. **Products** tab: request **Share on LinkedIn** and **Sign In with
   LinkedIn using OpenID Connect**. Both are approved straight away.
3. **Auth** tab: add the redirect URI above.
4. Vercel: `LINKEDIN_CLIENT_ID` and `LINKEDIN_CLIENT_SECRET`.

Limits: LinkedIn lets any app post as the person, but reading comments and
post results needs its **Community Management API**, which only approved
partners get. LinkedIn sign-ins last 60 days; without partner approval they
can't be renewed, so people are asked to connect again after that (the
Calendar says so if a post can't go out). The app sends `LinkedIn-Version:
202605`; LinkedIn supports each version for at least a year, so update
`LINKEDIN_VERSION` once a year.

### X

Since February 2026 X has no free or $200 Basic plan for new apps. It
charges **per use** from prepaid credits: about $0.015 per post, $0.005
per post read, $0.001 per reply read on your own account, $0.01 per
profile looked up (current prices: [docs.x.com pricing](https://docs.x.com/x-api/getting-started/pricing)).
So posting, replies and results all work once there are credits, and a
few hundred posts a month cost a few dollars.

1. [console.x.com](https://console.x.com), sign in with any X account and
   accept the developer terms. A project and an app are made for you.
2. **Billing**: add a card and buy a small amount of credits (for example
   $10). Set a monthly spending limit, and turn on auto-recharge if you
   want it never to stop.
3. The app's **User authentication settings**, **Set up**: App permissions
   **Read and write**, Type of App **Web App, Automated App or Bot**
   (a confidential client), Callback URI the redirect URI above, Website
   `https://creative-companion.app`, Privacy policy
   `https://creative-companion.app/privacy`. Save.
4. **Keys and tokens**, **OAuth 2.0 Client ID and Client Secret**: copy both
   (the secret shows once).
5. Vercel: `X_CLIENT_ID` and `X_CLIENT_SECRET`.

No review is needed: anyone can connect as soon as these are set. If the
credits run out, X refuses posts and the Calendar shows why.

### Bluesky

Nothing to set up. Each person makes an app password in Bluesky (Settings,
Privacy and security, App passwords) and pastes it in Settings, Connected
accounts. The password is used once to start a session and never stored.

### Pinterest

Pins are written with the social post once the person adds Pinterest to the
places they post (Creator and up). To post them for people:

1. [developers.pinterest.com](https://developers.pinterest.com), sign in
   with a **Pinterest business account** (free; convert yours in its
   settings), **My apps**, **Connect app**. Fill in the app's name, the
   website `https://creative-companion.app` and the privacy policy.
2. Pinterest reviews the request (usually a few days) and grants **Trial
   access**. In the app, **Redirect URIs**: add the redirect URI above
   (`.../api/social/callback/pinterest`).
3. Copy the **App id** and **App secret key**. Vercel: `PINTEREST_APP_ID`
   and `PINTEREST_APP_SECRET`.
4. With Trial access, pins the app makes are only visible to the person who
   made them. For everyone to see them, ask for **Standard access** (**My
   apps**, **Upgrade**) with a short screen recording of connecting
   Pinterest and pinning from the app.

Pins go to the person's first board, or a new "My work" board when they
have none.

### Google Business Profile

Google updates (shown on Search and Maps) are written with the social post
once the person adds Google Business to the places they post (Creator and
up). To post them for people:

1. [console.cloud.google.com](https://console.cloud.google.com): make a
   project, then **APIs and services**, **Library**, and enable **My
   Business Account Management API**, **My Business Business Information
   API** and **Google My Business API**.
2. **OAuth consent screen**: External, the app's name, support email,
   `https://creative-companion.app` and the privacy policy; add the scope
   `https://www.googleapis.com/auth/business.manage`. Publishing the
   consent screen with this scope needs Google's verification.
3. **Credentials**, **Create credentials**, **OAuth client ID**, Web
   application, with the redirect URI above
   (`.../api/social/callback/google`). Vercel: `GOOGLE_BUSINESS_CLIENT_ID`
   and `GOOGLE_BUSINESS_CLIENT_SECRET`.
4. **Ask Google for API access**: the Business Profile APIs start with a
   quota of zero. Fill in Google's
   [access request form](https://developers.google.com/my-business/content/prereqs#request-access)
   from a Google account that has managed a verified Business Profile for
   60 days or more, with the project number. Until it's approved, Google
   refuses every call.

The update goes to the first business location the Google account manages.

## After setting names in Vercel

Vercel only reads new settings when the site is built again: **Deployments**,
the latest one's **⋯** menu, **Redeploy**. Until then the platform still
says "Not available yet".

## 5. Check it works

1. Settings, Connected accounts: each platform you've set up shows
   **Connect**; the others say "Not available yet".
2. Connect your own account, approve a post on a shoot, and under its
   preview press **Post it for me**, **Now**. It should appear on the
   platform within a minute, and on the Calendar as "Posted" with a link.
3. Schedule another one five minutes ahead and leave the page. It should
   go out on time (that proves the every-minute job).

## Ask first, by hand, and notifications

A post on the calendar goes out in one of three ways (`scheduled_posts.mode`):

| Mode | When its time comes |
| --- | --- |
| `auto` | It goes out on its own (as above). |
| `ask` | It waits ("Ready for you" at the top of the Calendar) and the person gets a notification and an email with a preview. It goes out when they press **Post it**, with any last changes to the words. |
| `hand` | For TikTok, the blog, or an account that isn't connected. The person gets the same notification and email, and the Calendar has the photos (save or share them; on phones the share sheet can send them straight into the app), the words to copy, a link to the platform, and **I posted it**. |

The week planner (on a shoot) puts its posts on the Calendar with
**Put my week on the calendar**: ask first by default, or "Post on its
own". "Post it for me" under an approved post has an **Ask me first**
box too. Planning the week again (or removing it) takes its old posts
off the Calendar.

The every-minute job does this too: `claim_ready_posts()` moves due ask
and hand posts to "waiting" once each, and `runReady()` in
`publishServer.ts` tells their people (`src/lib/social/notify.ts`). A post
that waits is never sent unless the person presses Post it; if nobody
does, it stays waiting on the Calendar (and a line on Home).

### Notifications (Web Push)

Notifications go to each device where the person pressed **Notify me
here** (on the Calendar, in Settings under Connected accounts, or after
putting a week on the calendar). They work in Chrome, Edge, Firefox and
Safari on computers, Chrome on Android, and on iPhone and iPad only in
the app added to the Home Screen (iOS 16.4 or later); the page says so
there. The preview's photo shows where the system supports it (Chrome
on Android and computers); iPhone shows the words.

Set these in Vercel once:

```
npx web-push generate-vapid-keys
```

| Name | Value |
| --- | --- |
| `CC_PUSH_PUBLIC_KEY` | the **Public Key** it prints |
| `CC_PUSH_PRIVATE_KEY` | the **Private Key** it prints. Never change the pair once people have turned notifications on, or they'll have to turn them on again |
| `CC_PUSH_SUBJECT` | optional: `mailto:` and an address the push services can reach you at. Defaults to `mailto:<CC_FOUNDER_EMAIL>` |

Without them, notifications are simply not offered, and the email still
goes out.

### The email

The "ready" email uses the same Resend setup as feedback emails
(`RESEND_API_KEY`, `CC_EMAIL_FROM`; see `docs/deployment.md`) and goes to
the person's sign-in address. It shows the first photo, the words, and a
button that opens the post on the Calendar.

## Replies in your voice

Studio's **Replies** page (`/replies`, in the account menu, and a line on
Home when someone is waiting) brings in comments and direct messages from
every connected account, sorts them (asking to book or buy, questions, kind
words, everything else, probably spam) and drafts a reply to each in the
person's voice. Nothing is sent until they press **Send**. When they change
a draft before sending, the reply they actually sent is kept as an example
(the last 12), so later drafts sound more like them.

It uses the same platform permissions as above (comments and messages), so
there's nothing extra to register, with these limits:

- **Instagram and Facebook** messages can only be answered within 24 hours
  of the person's last message (Meta's rule). After that the page says to
  answer in the app.
- **X** reads replies and mentions (paid from credits, see above). Direct messages aren't read.
- **LinkedIn** doesn't let apps read comments or messages; the page says so.
- **Bluesky** and **Threads** work as soon as they're connected.

Each platform is read at most every two minutes while the page is open
(**Check now** reads it straight away). The inbox is one file in the
person's own storage (`social/inbox.json`), so it's private to them like
their shoots. Code: `src/lib/social/inbox.ts` (sorting and rules) and
`src/lib/social/repliesServer.ts` (reading, drafting, sending).

## Learning from results

After each publishing run, the same job reads how earlier posts did: a day
after each went out, and once more a week after (`collectResults` in
`publishServer.ts`, at most 10 posts a run, people on Studio only). The
numbers are saved with the post (`scheduled_posts.results`) and shown under
it on the Calendar ("184 likes · 15 comments · 1,656 people reached").

| Platform | What it shares |
| --- | --- |
| Instagram | likes, comments, saves, shares, people reached, views (`instagram_business_manage_insights`) |
| Facebook | reactions, comments, shares (Meta keeps changing Page reach numbers, so those are left out) |
| Threads | views, likes, replies, reposts and quotes (`threads_manage_insights`) |
| X | likes, replies, reposts, bookmarks, views (from credits) |
| Bluesky | likes, replies, reposts (public, no sign-in needed) |
| LinkedIn | nothing (partners only) |

`src/lib/social/results.ts` turns them into plain findings once there are
6 or more measured posts. Each post is compared with the person's usual
post **on the same platform**, so Instagram and X numbers can be compared
fairly, and a finding needs at least 3 posts on each side and a 30%
difference, so one lucky post never becomes advice. What it learns:

- **Best hours** to post, used by "Best time" when scheduling.
- **What works in the words** (how a post opens, caption length,
  hashtags), added to the drafts of social posts as gentle tendencies,
  never over the person's own voice or requests. Clients' voices are left
  alone.
- **Findings for the monthly report**, in plain sentences with what to do
  next.

A platform that refuses or doesn't answer is skipped quietly: results are
never worth an error.

## What it never does

- Post anything that wasn't approved, or anything to an account that
  wasn't connected by its owner.
- Post a post that asks first before the person presses Post it.
- Keep a platform's sign-in unsealed, or show it to the browser.
- Resend a post it isn't sure about.
- Send a reply nobody pressed Send on.
- Put the companion's personality behind Studio. Only connecting,
  scheduling and replies are Studio features.
