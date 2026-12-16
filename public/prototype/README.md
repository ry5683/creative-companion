# Click-through of the new design

Static pages exported from the "Creative Companion: finished screens" design canvas
(plus the editor, posting and quieter-Companion mocks), so the whole new look can be
clicked through on the testing site at `/prototype`. Nothing here talks to the app:
no sign-in, no data, nothing saved or posted.

- `*.dc.html`: one screen each (`-Try` = phone, `-Desk` = web). `Start.dc.html` lists them.
- `support.js`: the canvas's design runtime that renders those pages (React bundled in).
- `img/`: the sample photos, named by their canvas asset id.
- Each page has an "All screens" link back to Start (bottom right on wide windows, a small tab on the left edge on phones).
- `next.config.ts` redirects `/prototype` to Start and gives this folder a CSP that allows `unsafe-eval` (the runtime needs it).

This is a reference for building the real pages, not part of the app. Delete the folder once every page is built for real.
