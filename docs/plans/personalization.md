# Personalization and growth

The plan for helping the companion learn each photographer faster, making
the first five minutes feel personal, and reaching new photographers, with
measured results at each step. The full assessment Ryan approved on Dec 6,
2026 lives outside the repo; this file keeps the parts the code needs: the
phases, the baseline, and the decisions made along the way.

The rule throughout: the creator leads. The companion assists without
replacing their voice or interrupting their work, and every learned thing
can be seen, edited and forgotten.

## Phases

| Phase | What | Done when |
| --- | --- | --- |
| 0 | Measure today's learning with three fictional creators (`experiments/personalization`). | The study runs in one command, its mechanics run in `npm test`, and the baseline below is recorded. |
| 1 | Smarter learning: matching by meaning, contradictions surfaced, better filing, fewer repeated questions. | Against the labeled examples: 90%+ paraphrases merged, 5% or fewer wrong merges, every seeded contradiction surfaced with nothing changed without a tap, 90%+ filed right, no question about a known fact. At most one extra AI call per saved preference, never per draft. |
| 2 | "That actually sounds like me" in five minutes: optional samples, up to two tap-to-answer questions, a sample caption, one correction that rewrites it at once. In-app measures ship with it. | Median under 3 minutes to the first sample, at most 3 AI calls before it, 70%+ of starters finish, 3 of 5 testers rate it 4 or 5. |
| 3 | Public landing page and a demo with no sign-up, protected against abuse and cost. | Mobile Lighthouse 90+ performance and 95+ accessibility, demo p95 under 6 s, a 1,000-request flood bills no more than the daily cap, visitor text never stored. |
| 4 | Privacy-first funnel and retention dashboard: no cookies, no third-party trackers, no content or emails in events. | All six measures visible daily; a test proves events carry no content, emails or IP addresses. |

## Baseline (Phase 0, Dec 6, 2026, main at 3d1dfc2)

From `npm run eval:personalization` with the placeholder writer. The voice
check needs an AI key and has not been run yet.

| Measure | Today |
| --- | --- |
| Paraphrases kept as one preference | 2 of 24 (8%) |
| Unrelated or conflicting pairs wrongly merged | 2 of 36 (6%). Both were contradictions ("Use more exclamation marks" / "No exclamation marks ever"), so the later one silently replaced the earlier. |
| Contradictions flagged | 0 of 16 |
| Feedback filed in the right place | 31 of 40 (78%). Misses are mostly forever preferences phrased without "always", "never" or "remember", and shoot-wide instructions without "this shoot". |
| Stated preferences saved twice or more in a journey | 5 of 15 |
| Stated preferences lost | 0 of 15 |
| Fixes repeated on 2+ shoots learned as a habit | 0 of 3 (each repeat used different words) |
| Contradictions left active with no question | 3 of 3 |
| "All writing" preferences missing from the blog | 1 of 6 |
| Shoot-only instructions leaked to another shoot | 0 |
| Known venue facts visible to the next shoot's question | 0 of 3 |
| Other creators' preferences in a creator's prompts | 0 |

What the numbers say:

- Separation works: nothing leaked between creators or between shoots.
- Matching by shared words is the main weakness. It misses most
  paraphrases, so habits said in different words are never learned and the
  same preference is saved more than once.
- Contradictions are never noticed, and when two opposite instructions
  share words they are merged, so the newer one replaces the older without
  asking.
- A preference switched from "this draft" to "forever" in the feedback
  panel keeps the format it was said on (captions only) unless the
  photographer also changes "applies to". That is why "Avoid hype words"
  never reached Studio Kestrel's blog.
- "Repeated corrections" in `creatorMetrics()` uses the same word matching,
  so it under-counts repeats said in different words. It will read better
  once matching improves; compare it only within the same matcher.

## Phase 1 results (Dec 6, 2026)

What changed:

- `src/lib/meaning.ts`: when something is learned, one short call to the
  small model (Claude Haiku 5.5, `size: "small"`, low effort) says which
  earlier instructions mean the same and which contradict it. Forever
  preferences always get it (only it can see a contradiction); one-off
  fixes only when shared words found nothing. If the call fails or the
  daily AI limit is reached, shared words decide, as before.
- Contradictions: the new preference records `conflictsWith`. Until the
  photographer chooses on Teach me ("This one", "The earlier one", "Both,
  for different posts"), the newer one applies and the older is paused.
  Nothing is turned off without a tap.
- The same preference said about two kinds of writing becomes "all
  writing".
- Filing rules in `src/lib/scope.ts` recognize more forever wording ("my
  posts", "stop using", "in general", "don't ever"), shoot-wide wording
  ("this family", "all of these") and fact corrections ("That was the first
  look", "was in Napa, not Sonoma").
- A note switched to "every shoot" in the feedback panel now applies to the
  writing its words name (all writing unless they name one), instead of
  only the draft it was said on.
- The companion's question now sees facts confirmed on the photographer's
  earlier shoots at the same venue and does not ask them again.

Measured with the placeholder writer:

| Measure | Before | After |
| --- | --- | --- |
| Filed right, labeled comments | 31/40 | 40/40 |
| Filed right, 20 held-out comments | not measured | 20/20 (written by the same author after the rules, so still optimistic) |
| "All writing" preferences missing from the blog | 1/6 | 0/6 |
| Known venue facts visible to the next question | 0/3 | 3/3 |
| Leaks between creators or shoots | 0 | 0 |

Not yet measured: paraphrase merging, contradictions caught and habits
learned depend on the real small model, and this environment has no AI
key. Run `npm run eval:personalization` with `ANTHROPIC_API_KEY` in
`.env.local`: the report puts shared words and the meaning check side by
side on the 60 labeled pairs, and the journeys then use the meaning check.
The Phase 1 targets (90% of paraphrases merged, 5% or fewer wrong merges,
every contradiction surfaced) are judged on that run.

## Phase 2 (Dec 6, 2026)

`/start` (`src/lib/quickStart.ts`, `src/components/QuickStart.tsx`), offered
by a card on Home until it is finished or skipped, and only while nothing
has been taught yet:

1. Paste two or three things you wrote (80 characters or more each).
2. Up to two taps, only where the samples disagree with each other: emojis
   (never, one or two, freely) and who you talk to. Each answer is saved as a
   habit you can edit on Teach me.
3. A caption for a made-up wedding in your voice, beside a hand-written
   generic one.
4. "What's off?" is saved as a habit for all writing and the caption is
   rewritten at once, with the earlier version a tap away.
5. "Does this sound like you?" 1 to 5. Answering approves the voice profile,
   so real drafts use it.

AI calls before the first caption: the profile and the caption (Sonnet),
plus at most one small meaning check if both taps are answered. Three at
most, as targeted.

Measured per person in `creators/<id>/onboarding.json`: when it was opened,
samples given, first caption shown, corrections, rating, finished or
skipped. Only times, counts and the rating: never the writing. Phase 4
reads these for the dashboard.

Not yet measured: time to the first caption and the "sounds like me" score
need real people and the real model. The 3 to 5 photographer test is the
next step for this phase.

## Phase 3 (Dec 6, 2026)

**Removed Dec 7, 2026** to be rebuilt, and **rebuilt Dec 8, 2026** without
the demo: the new landing page explains how the app works and has the live
companion guide visitors (see docs/how-the-code-works.md, "Signed-out
visitors"). What follows describes the first version (git history has it).

Landing page at `/welcome` (`src/components/landing/`), where hosted
signed-out visitors to `/` are sent (`src/proxy.ts`). Sections: hero
("Your work. Your voice. More time to create." and "Right beside you, every
shoot."), how it works, the demo, Lightroom Classic and Resolve Studio
(claims checked against `docs/lightroom-plugin.md` and
`docs/resolve-script.md`), how it learns, privacy and control, and
"Request early access".

Demo (`src/lib/demo.ts`): three fictional shoots, one pasted caption (40
to 1,200 characters), one Claude Haiku 5.5 call at low effort. Protection:
a hidden field for bots, then the database counts the run before the AI is
asked (`supabase/migrations/20261206000000_public_site.sql`): 3 a day per
visitor and 300 a day in all, checked one at a time under a lock. The
database functions refuse anyone without the server's `CC_DEMO_KEY`. Past
any limit, on a failure or after 12 seconds, a prepared example from a
fictional photographer is shown instead.

Measured (Dec 6, local production build, Lighthouse mobile):

| Target | Result |
| --- | --- |
| Performance 90+ | 92 to 99 over runs |
| Accessibility 95+ | 100 |
| A 1,000-request flood bills no more than the cap | 300 of 1,000 reach the AI, against the real migration in PGlite and in memory |
| Visitor text never stored | Only kind, a daily visitor code and the time are kept; a test checks logs and the limits never see the text, even when the AI's error quotes it |
| Under half a cent a demo | Worst case about $0.002 (Haiku 5.5 at $0.10 / $0.50 per million tokens, 4,000-token cap including thinking); typical about $0.0003 |
| Demo p95 under 6 s | Not measured yet: needs the real model. The 12-second cutoff shows an example instead of waiting longer |

## Phase 4 (Dec 6, 2026)

`/insights`, founder only (`CC_FOUNDER_EMAIL`), linked from Teach me's
feedback numbers. Counted by `src/lib/analytics.ts` into
`supabase/migrations/20261206120000_funnel.sql`:

| Measure | Counted from |
| --- | --- |
| Landing page to early access (and to the demo) | Different visitors per day per step: `view` (a beacon from the page), `demo`, `early` |
| Quick start finished | `qs_open`, `qs_finish`, `qs_skip` |
| Time to the first sample | `qs_sample` with the seconds since opening; the page shows the median |
| Approved as first written, revisions | `approve` with the version approved, `approve_unedited`, `revise` |
| Came back the next week | `active`, once a day per person (from the account bar's `/api/auth/me`) |
| "That sounds like me" | `qs_finish` with the 1 to 5 rating |

Privacy: no cookies and no outside scripts. Website visitor codes rotate
daily and are thrown away after two days, leaving daily counts. App events
have no text column but their name (tested), are deleted with the account,
and are capped at 500 a person a day. Do Not Track and Global Privacy
Control stop all counting, in the browser and on the server. The report
the founder sees holds counts only (tested: no account ids or visitor
codes in it).

## Decisions

- **Dec 6, Phase 0.** The study drives the app's real learning code in its
  own data folder, rather than a copy of the logic, so it measures what
  ships. Journeys use the placeholder writer to stay free and fast; only
  the voice check uses the real model.
- **Dec 6, Phase 1.** Meaning is judged by one small model call when
  something is learned, not by embeddings: preference lists are short, and
  it avoids a new vendor and a vector database. Word overlap stays as the
  fast path and the fallback. The call counts toward the person's daily AI
  limit like any other; when the limit is reached, matching quietly falls
  back to shared words.
- **Dec 6, Phase 1.** Filing stays rules, not a model: the guess is shown
  while typing, so it must be instant and free, and the rules now reach the
  target on both labeled sets. A model can be added later if real feedback
  shows misses.
- **Dec 6, Phase 2.** The generic caption is written by hand, not
  generated: it costs nothing, and it shows the usual failure (hype words,
  emojis, hashtags) clearly. The voice profile stays unapproved until the
  person rates the sample, so nobody's real drafts change before they have
  seen what their voice produces.
- **Dec 6, Phase 3.** The demo's limits live in the database, not in the
  server's memory, because Vercel runs many instances. The hosted app still
  never uses the Supabase secret key: the database functions are open to
  signed-out callers but refuse anyone without `CC_DEMO_KEY`, whose hash
  only the database owner can set.
- **Dec 6, Phase 3.** A visitor is a keyed hash of their address, browser
  and the date. It rotates daily, can't be reversed without the key, and is
  deleted after two days. No cookies.
- **Dec 6, Phase 3.** The bot check is a hidden field for now. The database
  limits are what cap the cost; a challenge such as Cloudflare Turnstile can
  be added later, and would add an outside script to the page.
- **Dec 6, Phase 3.** The main button is "Request early access" (the
  recommended choice while Ryan's answer is open): sign-ups stay invite
  only.
- **Dec 6, Phase 1.** Until a contradiction is settled the newer preference
  wins in drafts, because it is the photographer's latest word. The older
  one is paused, not changed, so choosing "The earlier one" restores it
  exactly.

## Open questions

- Before Phase 3 goes public: confirm waitlist over open sign-ups, move
  Vercel from Hobby to Pro (Hobby is non-commercial only, see
  `docs/deployment.md`), confirm the demo's daily total (300, at most about
  $0.60 a day), and whether to add Turnstile.
- Phase 2's satisfaction target needs 3 to 5 working photographers.
