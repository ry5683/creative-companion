# Bringing the redesign into the app

The redesign was built as a single-file prototype (v40, `app-live.src.html` in
the project's handoff folder) with mocked data. This plan moves it into the
real app in reviewable pieces. Each piece ships behind nothing: it replaces the
old look as it lands, and the app keeps working between pieces.

Ground rules carried over from the prototype:

- Personal colors (you and the companion) touch only the companion, progress
  and the one "yes" action. System colors never change.
- The companion's mood changes only its body language, never the quality or
  speed of its help.
- Uploads are stored as the original files, untouched. Any decoding (HEIC,
  DNG previews, HEVC) is for on-screen previews only.
- American spelling in all copy.
- PR 88 (the earlier "living light" pass) is left as it is; this work replaces it.

## Pieces, in order

1. **Design system and fonts** (this PR). Paper-and-ink tokens, warm greys,
   the Cinema pair (you #F28C38, companion #17A398), Bricolage Grotesque +
   Instrument Sans + Geist Mono, rounder corners, film grain, lit primary
   buttons. Done by remapping the palettes in `globals.css`, so components
   pick it up without edits.
2. **Marks and icons.** A `CompanionMark` component (two squares, negative
   space cut, idea square; spacing PAIR_D 16.5, idea 86% of the overlap),
   replacing the corner-pair logo, `icon.svg`, the dock and home-screen icons
   (dark icon: ink ground, Cinema pair, cream idea). The home-screen icon uses
   the same spacing as the app (Ryan, Dec 5).
3. **App shell.** Top bar (Home, Review, Approved, Feedback, avatar menu with
   Sign out; Settings joins with piece 7), the Home page, Approved history, and
   the themed Supabase email templates (docs/email-templates).
4. **The companion.** Lively, Calm and Quiet modes; flight, docking, sleep,
   wake-up, reactions and quirks; tips as a speech bubble with spotlight
   (Lively) or the in-page card (Calm, Quiet); holding still while a tip is
   open; reduced-motion fallbacks; the welcome (slow clockwise orbit, idea
   pops, he smiles and hops, tap to skip). Shapes (295 built in, context picks, Free
   spirit) follow as their own PR.
   - 4a: the welcome, and Calm and Quiet in the voice bar (`src/lib/companion/`,
     `src/components/companion/`). Reactions go through `companionReact`,
     `companionHold` and `companionSay`, which Lively reuses.
   - 4b: the Lively engine (`src/lib/companion/lively.ts`, `LivelyCompanion`).
     Lively is the default; reduced motion shows Calm. Pages can mark
     `data-companion-focus`, `data-companion-avoid` and `data-companion-stage`.
   - 4c: the tips bubble and spotlight. Tips go through
     `src/lib/companion/tips.ts` (`setTips(source, tips)`, each with its spot
     as `at` and its fix as an action). The shoot page reads the draft on
     screen with `src/lib/companion/checks.ts` (typos, the same word twice,
     spaces, lowercase starts, exclamation marks, salesy phrases, hashtags);
     piece 5 adds Fix all and the approve warning on top.
   - 4d: quirks, mood and shapes. `src/lib/companion/pet.ts` (yawn, sneeze,
     big sneeze, hiccups, shake, dizzy, adore, petting; waiting for room;
     context picks), `mood.ts` (glow and dim, Free spirit and its mood
     colors), and `shapes/` (294 built-in shapes as a lazy chunk; parts are
     checked by `shapes/parts.ts`). Shapes Claude draws come from
     `POST /api/companion/shape`. Free spirit sits in the account menu until
     Settings. A photo can carry `data-companion-seen="cat, coffee cup"` for
     him to notice; piece 6 fills it from Claude's "seen" and "fits" per photo.
5. **Review.** Draft review with live checks (typos, doubled words, hashtags,
   salesy phrases), Fix all, the idea-born apply effect, suggestions log with
   undo, touch carousel, and the 9:16 TikTok beat editor.
   - 5a: Fix all (`fixEverything` in `checks.ts`, re-checked after each fix;
     a source's `fixAll` in the tips store, skipping what you said Not now
     to), the approve warning (`holdApproval` in `useDraftTips.ts`, once per
     draft, with the fix and Approve anyway; `decide()` asks first), and the
     idea-born apply effect (`src/lib/companion/born.ts`, `.cc-born` and
     `.cc-dev` in globals.css) after every fix and spoken word change.
   - 5b: the suggestions log (`src/lib/companion/suggestions.ts`, localStorage
     `cc-sglog` per shoot and `cc-sg-mute` for families turned off;
     `SuggestionsLog.tsx`, opened from "Suggestions (n)" above the drafts).
     Undo it (`undoChange` swaps just that change back, even after other
     edits), Use it after all, Stop suggesting this / Suggest this again;
     Not now and Shoo are logged through a tip's `onQuiet`. Approved drafts
     are locked. Settings (piece 7) should list the families turned off.
   - 5c: touch carousel (`SwipeCarousel` in `PostPreview.tsx`): the photo
     strip follows your finger, settles past 20% of the width or on a quick
     flick, gives a little at the ends, and leaves vertical drags to the
     page; arrows and the left/right keys still work.
   - 5d: the TikTok. Beats carry an optional `role`, `camera` and `sound`
     (`src/lib/beats.ts`: names, loose reading of what Claude writes, camera
     motion); reels get `cover` and `captions`. The prompt asks for hook,
     setup, twist, payoff, call to action and a loop. `TikTokPreview.tsx`
     plays in 9:16 (tap to pause, hold to peek, swipe for the next beat,
     scrub bar, burned-in captions); `TikTokBeats` in sections.tsx is the
     script beside it, edited in place. He reads the whole script (caption,
     hook, each beat; `PART_JOIN` keeps parts apart) and offers captions.
6. **New shoot.** Upload (originals kept untouched in storage), photo
   previews for phone formats, cover pick, own/client, outputs, typed or
   spoken note, name suggestions. The storage it needs is in
   `20261205000000_originals_and_account.sql`: originals go from the browser
   straight to storage (`keepOriginal` in sections.tsx, `startOriginal` /
   `finishOriginal` in store.ts, `uploadTarget` in the storage interface), a
   DNG's working copy comes from its embedded JPEG preview
   (`lib/rawPreview.ts`). Settings (`lib/prefs.ts`, `lib/prefsSync.ts`,
   `/api/prefs`) and the website capture (`lib/siteCapture.ts`,
   `/api/site/capture`) are kept in the account, with localStorage as the
   first-frame copy.
   - Built: `/new` (`NewShoot.tsx`). Photos open in the browser as they're
     added (a file the browser can't open is caught before anything is
     made); nothing is sent until Write, then the shoot is made
     (`createShoot` in `lib/newShoot.ts`: client as a confirmed detail, the
     note, typed or spoken, and `project.make`), each photo goes up with its
     original, and the shoot opens with `?write=1` and writes what was asked
     for (`postsToWrite`). A failed upload offers Try again on the same
     shoot. Name suggestions: `POST /api/shoots/names` with up to six small
     JPEG copies, the note and earlier shoot names; it also says what's in
     each photo (`photo.seen`), and `POST /api/projects/[id]/seen` looks at
     the rest. `useSeenTags` puts `data-companion-seen` on the shoot's photos
     for the companion. "Make" offers what the app can write (social post,
     blog post, TikTok); newsletter and shop listing aren't draft kinds yet.
     Videos aren't taken here yet.
7. **Settings.** Sticky preview beside compact rows: companion mode, name,
   personality, Free spirit, colors (from my work, each shoot, I'll pick),
   appearance (light, dark, match my editing app), you (name, photo), voice.
   `/settings` (`SettingsView.tsx`): every change shows straight away and is
   kept only on Save (save bar, Cmd/Ctrl+S, Discard, and "Save your changes
   before you go?" when leaving). Your look lives in `src/lib/look.ts`
   (localStorage `cc-look`: colors and where they come from, his name and
   personality, the editor to match); `paint()` puts it on `<html>` and leaves
   a copy in `cc-paint` that `THEME_SCRIPT` replays before the first frame.
   Colors from your work are pulled from each shoot's cover thumbnail
   (`photoSwatches`); "Each shoot" and Match my editing app follow the shoot
   on screen (`setShootLook` from Workspace). Free spirit and the mode moved
   here from the account menu; the theme switch left the top bar. Your photo
   is kept in `cc-profile`. All of it is also kept in the account
   (`lib/prefsSync.ts`).
8. **Voice and tones.** Map the prototype's habits, tone suggestions and
   cooldowns onto the existing `brandVoice` and `learning` code, server side.
   Habits were already there (`learning.ts`: preferences said straight out
   settle at once, ones asked for on more than one shoot settle over shoots).
   Tones are `src/lib/tones.ts`, kept in the creator's learning file: six
   tones, at most two offers a shoot and one per open draft
   (`GET /api/projects/[id]/tones`), shown by `useToneTips` as a tip that
   isn't a fix. Yes rewrites that draft (a change for this draft, then
   revise); yes on three shoots settles it as a preference. Not now rests it
   2 shoots, then 4; three in a row retires it, unless the creator's own
   words lean that way since (2, or 3 once retired), when it comes back with
   a reason. Teach me (`TeachVoice.tsx`, `POST /api/creators/[id]/voice`)
   takes typed or spoken words (the voice-note recorder: tap to start, tap
   to stop, check the words), keeps them as samples of how you talk
   (`buildSaidSection` in the prompts, style only), and settles any rule in
   them at once (`rulesIn`). The learning page shows each tone's status with
   Suggest again and Don't suggest, and what you've told him with Forget.
9. **Previews.** Platform picker (Instagram, Facebook, X, Threads, LinkedIn,
   Bluesky) with profile views, and the blog preview on your own site (capture
   and Google Fonts matching, with `fontindex.json` as a static asset).
   - 9a: Bluesky joins the platforms (300 characters, 4 photos, a compose
     link in the phone kit). Official marks (`BrandMark` in
     platformIcons.tsx) on the picker and the preview header. "In the feed"
     or "On your profile": Instagram's grid with the new post first (3:4),
     and for the others your header, the post, then earlier posts as soft
     blanks. Your photo from Settings is the avatar.
   - 9b: the blog on your own site (capture and font matching).
