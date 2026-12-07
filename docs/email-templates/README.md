# The emails Creative Companion sends

Every email matches the sign-in screen: the cream ground, one rounded card with
the mark at its top, the Bricolage headline, a muted tagline and the
full-width companion button. In mail apps that ask for it (Apple Mail, iOS
Mail, Outlook for Mac and Outlook.com), they turn dark like the app.

The design lives in `src/lib/email-design.ts`. The files here are built from
it: don't edit them by hand.

## The sign-in emails (sent by Supabase)

| Supabase template | Subject | File | Sent when |
| --- | --- | --- | --- |
| Magic Link | Your Creative Companion sign-in link | magic-link.html | Every sign-in, from the sign-in screen and the Lightroom plugin |
| Invite user | You're invited to Creative Companion | invite.html | You invite someone from the Supabase dashboard |
| Confirm signup | Confirm your email for Creative Companion | confirm-signup.html | Not sent while accounts are invite-only |
| Change Email Address | Confirm your new email for Creative Companion | change-email.html | An account's email is changed |
| Reset Password | Your Creative Companion sign-in link | reset-password.html | A password reset is asked for (there are no passwords, so it signs in) |
| Reauthentication | Your Creative Companion code | reauthentication.html | An account change asks to confirm it's you |

### Putting them live

They live in Supabase, not in the app, so after a change:

1. `npm run emails:build` (rewrites these files and the mark in `public/email/`).
2. Merge, so the mark and fonts are on the site before the emails point at them.
3. `npm run emails:push`. It needs `SUPABASE_ACCESS_TOKEN` in `.env.local`, a
   personal access token from https://supabase.com/dashboard/account/tokens
   (keep it on your own computer, never on Vercel). It lists what will change
   and asks before sending.

Or by hand: open each template under **Authentication → Email Templates**
(https://supabase.com/dashboard/project/_/auth/templates), paste the subject
and the file's contents, and save.

Notes:

- Links use the `token_hash` style, so they work in any browser, such as a
  phone's mail app. `/auth/confirm` accepts every type they use (a test
  checks this).
- The Magic Link email keeps a code (`{{ .Token }}`) beside the link. The
  Lightroom plugin signs in with it, and so does the installed app, which on an
  iPhone or iPad doesn't share Safari's cookies, so the link can't sign it in.
- Supabase runs these through Go's `html/template`, which drops HTML comments,
  so they use no Outlook conditional comments.
- The mark is a PNG (`public/email/mark.png`, and `mark-dark.png` for dark
  mode) at three times its size, with "Creative Companion" as its alt text
  for mail apps that hold images back.
- Instrument Sans and Bricolage Grotesque come from `public/email/fonts/`
  (served from this site, not Google) in mail apps that load web fonts. The
  rest use the system font.

## The app's own emails (sent through Resend)

Testers' feedback and server error alerts to the founder (`src/lib/email.ts`)
go as plain text plus an HTML version in the same look. The mark shows when
`CC_SITE_URL` is set.
