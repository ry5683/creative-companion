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

1. Three fictional creators get the same samples and the same approved profile.
2. One gives feedback on Rosa and Malik's wedding (the lessons are in
   `fixtures.ts`). Three lessons should carry over; one is for that draft only.
3. All three write Lena and Marcus's wedding from identical facts, in three ways:
   - **rules**: the lessons go into the draft prompt, which is what the app does now
   - **control**: no lessons
   - **edited**: written with no lessons, then an editor applies them with the
     fewest possible changes (`editPass.ts`)
4. The three results are saved as `version-1.md` to `version-3.md` in a random order.

Why three: in the first two runs Ryan preferred the control both times. The
rules version followed every lesson but read stiffly. The edited arm tests
whether lessons applied afterwards, like an editor would, keep the natural
writing.

Fill in `review.md` before opening the `key` folder. `key/key.json` says
which version is which, how many parts the editor changed, and has automatic
checks for each:

| Check | What it looks for |
| --- | --- |
| `bannedWords` | magical, fairytale, breathtaking (one lesson rules them out) |
| `narrativeOpensWithWeather`, `blogOpensWithWeather` | an opening about the weather (one lesson rules it out; Lena and Marcus's notes start with the weather on purpose) |
| `captionSentences`, `captionEmoji`, `captionEmojiOnlyAtEnd` | the caption lesson: three sentences at most, one emoji at the end |
| `fromWeddingA` | names or details from Rosa and Malik's wedding leaking into Lena and Marcus's |

If the output says "PLACEHOLDER WRITER", no AI key was read and the result means nothing.

One run is one sample. Run it three times before reading anything into it:
the model writes differently each time.
