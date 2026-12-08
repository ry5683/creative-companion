# Personalization study

An experiment, kept apart from the application. It measures how well the
companion learns a photographer, so changes to the learning system can be
compared with today's behavior before they are adopted. It is Phase 0 of
[docs/plans/personalization.md](../../docs/plans/personalization.md).

Everything here is **fictional**: three invented creators with clearly
different voices (`creators.ts`) and hand-labeled examples of what
photographers say (`labeled.ts`).

| Creator | Voice |
| --- | --- |
| Wren Hollis | Documentary weddings. Short, lowercase, understated, no emojis. |
| Bea Okafor | Family and newborn. Warm, chatty, emojis, talks to the parents. |
| Studio Kestrel | Commercial video. Crisp, third person, lists gear and deliverables. |

## Running it

```
npm run eval:personalization
```

The report is printed and saved to a dated folder under `output/`
(git-ignored). The run uses its own data folder there, so the app's own
shoots are never touched.

Without an AI key only the mechanics run (free, a second or two). With
`ANTHROPIC_API_KEY` in `.env.local`, the voice check also runs with the
real model: about 20 calls, with tokens and seconds for each in the report.
The voice check writes each caption twice, from the profile alone and then
with examples of the creator's own writing, so the two can be compared.

The mechanics also run in `npm test` (`tests/personalization-eval.test.ts`),
which checks that nothing leaks between creators or between shoots.

## What it measures

| Measure | How |
| --- | --- |
| Semantic matching | 60 labeled pairs: paraphrases should merge, unrelated pairs should not, contradictions should be flagged. |
| Filing | 40 labeled comments: draft only, this shoot, a fact, or forever. |
| Learning speed and retention | Each creator's four-shoot journey through the app's own code: stated preferences saved once (not twice, not lost), and fixes repeated on 2+ shoots learned as a habit. |
| Contradiction handling | Each journey ends with a preference that contradicts an earlier one. |
| Cross-project learning | Preferences meant for all writing must reach the blog on the last shoot; shoot-only instructions must not reach other shoots. |
| Unnecessary questions | A fact confirmed on shoot 1 at the same venue must be visible to the question asked on shoot 4. |
| User data isolation | No creator's preferences may appear in another creator's prompts. |
| Examples of their own writing | Each creator's samples stand in for posts read from their accounts and site: examples must reach the caption and blog requests, only the creator's own, with no names or years left (`examples.ts`). |
| Brand voice accuracy (real model) | The last caption is checked for each creator's rules (emojis, lowercase, banned words), and a blind reader picks which creator wrote it from their samples. |
| Cost and latency (real model) | Tokens and seconds for every call, by kind. |

## Comparing a proposed change

`scorePairs()` and `scoreScopes()` take the matcher or scope guesser as an
argument. Pass the proposed one to score it on the same examples as
today's, then run the journeys on a branch that uses it.

## Limits

The journeys use the placeholder writer, so they measure what is
remembered and passed to the writer, not writing quality. The voice check
is three captions, one per creator: it catches a broken voice, not a subtle
one. Only real photographers can say "that sounds like me".
