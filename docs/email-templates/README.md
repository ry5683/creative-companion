# Sign-in emails in the new look

These are the sign-in emails in the redesign's look. They live in Supabase, not in the app, so after a change paste them into Supabase: Authentication > Email Templates.

| Template | Subject | Body |
| --- | --- | --- |
| Magic Link | Your Creative Companion sign-in link | magic-link.html |
| Invite user | You're invited to Creative Companion | invite.html |

- The links use the token_hash style from docs/deployment.md, so they work in any browser (the app's /auth/confirm accepts type=email and type=invite).
- The Magic Link email keeps the Lightroom plugin code line ({{ .Token }}).
- No images or SVG: the mark is built from table cells, so it shows even when a mail app blocks images.
- The app fonts (Instrument Sans, Bricolage Grotesque) show where the mail app has them, and fall back to the system font elsewhere.
