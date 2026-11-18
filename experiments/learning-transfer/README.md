# Learning transfer experiment

Does a lesson the companion learned on one wedding help on a different one?

Everything here is **fictional**: an invented studio ("Juniper & Vale"), six
invented writing samples, and two invented weddings. It shows whether the
learning loop works mechanically and whether lessons carry over. It does
**not** show that a real photographer would recognise their own voice.

## Try the loop yourself in the app

```
npm run seed:fictional
npm run dev
```

This adds the fictional creator, with its samples, and both weddings to your
app data. It adds and never changes anything else. In the app:

1. Choose **Juniper & Vale Studio (fictional)** under "Working as".
2. Open **Brand voice**, create the profile, and approve it.
3. Open **Rosa and Malik**, generate the narrative, and give feedback.
4. Open **Lena and Marcus**, generate, and see whether it needed fewer of the same corrections.
5. Open **What it has learned** to see what was kept, and why.

## Run the blind comparison

```
npm run experiment:transfer
open experiments/learning-transfer/output
```

The run works in its own data folder inside the output, not in your app data.

1. A fictional creator gives feedback on Rosa and Malik's wedding (the lessons
   are in `fixtures.ts`). Five should carry over, three mechanical and two
   about taste; one is for that draft only.
2. One target wedding is written four ways from identical facts. The target
   is a different wedding each run (Lena and Marcus, Imani and Theo, Sofia and
   Ren, in turn; `WEDDING=2` picks one). The four ways:
   - **A, control:** no lessons
   - **B, prompt:** the lessons given to the writer as rules (the app's original way)
   - **C, edit:** written without them, then an editor applies them with the
     fewest changes; a guard throws away edits that add words
   - **D, soft:** the lessons given to the writer as tendencies to lean towards
3. B, C and D run through the app's real drafting code. The four results are
   shuffled into `version-1.md` to `version-4.md`.

Fill in `review.md` before opening the `key` folder: rank all four, rate how
natural each is (1–5), and list anything made up. `key/key.json` says which
version is which, with automatic checks, cost, seconds, and what the editor
changed or had thrown away:

| Check | What it looks for |
| --- | --- |
| `bannedWords` | magical, fairytale, breathtaking |
| `narrativeOpensWithWeather`, `blogOpensWithWeather` | an opening about the weather |
| `captionSentences`, `captionEmoji`, `captionEmojiOnlyAtEnd` | three sentences at most, one emoji at the end |
| `fromWeddingA` | details from Rosa and Malik's wedding leaking in |
| `explainingPhrases` | phrases that usually explain why a moment mattered (a taste lesson; rough) |
| `namesNotInFacts` | names in the writing that are not in the wedding's facts |

## The decision

After six judged runs, `npm run experiment:summary` prints average ranks,
natural ratings, lessons followed, cost and time per arm, and applies the rule
agreed before any results were seen (`summary.ts`):

- **When an arm (C or D) becomes the default:** it must beat B in at least two
  thirds of runs, follow the mechanical lessons at least as well as B, and be
  ranked last no more often than A.
- **If both qualify:** the better average rank wins; on a tie, the cheaper one.
- **Otherwise:** the app keeps the original way, and we rethink.

One judge and a fictional studio: the result is provisional until real
photographers use it.

If the output says "PLACEHOLDER WRITER", no AI key was read and the result means nothing.

One run is one sample. Run it three times before reading anything into it:
the model writes differently each time.
