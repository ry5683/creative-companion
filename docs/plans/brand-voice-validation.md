# Brand voice: real-model validation

Status: **not yet run.** Everything tested so far used the placeholder
writer, which cannot read samples. Nothing below has real-model results.

How to tell the two apart in the app: any profile or draft made without a
real AI key carries a grey **Placeholder writer** badge. Results with that
badge say nothing about writing quality.

## Before starting

- `.env.local` contains `ANTHROPIC_API_KEY`. Never paste the key anywhere
  else, including chat.
- You are on the `brand-voice` branch (PR #3) and the app is running.
- The home page does not show the placeholder notice.

## 1. Representative samples

| Kind | What to use | How many |
| --- | --- | --- |
| Blog post | Posts about one specific wedding they photographed | 2 or 3 |
| Instagram caption | Captions they wrote themselves, not reposts | 2 or 3 |

Leave out planning guides and advice posts. The app writes wedding recaps,
and a guide teaches the profile to give advice in the second person.

Ask which pieces they are proudest of, not which are newest.

## 2. Create the profile and review it

Create the profile, then check each field against this list before
approving. Record the answers.

| Check | Pass looks like |
| --- | --- |
| Specific | It names habits you could spot on the page ("opens with one small moment told in the past tense"). Words like "warm" or "authentic" on their own are a fail. |
| Usable | A stranger could write a paragraph from it that the photographer recognises as hers. |
| Blog and caption differ | The two sections say different things where the samples differ. |
| No borrowed facts | No names, venues, vendors, songs or years from the samples. The amber "Taken from your samples" box is empty. |
| Patterns are shapes | Openings and closings use [placeholders], not sentences copied whole. |
| Avoid list is real | Every entry is something she would in fact never write. |

If a field fails, edit it by hand and note what you changed. That list of
edits is the most useful finding of the whole exercise.

## 3. Carry-over check on an unrelated project

Use a project that shares no names, venue or vendors with the samples.

1. Approve the profile. Generate narrative, carousel and blog.
2. Confirm each draft has the **Brand voice** badge and no placeholder badge.
3. Read each draft for anything from the samples: a name, a place, a
   vendor, a song, an event that did not happen at this wedding.
4. Check the amber "not in your confirmed details" box on each draft.
5. Look for square brackets left in the text.

Record every carry-over, however small, with the sentence it appeared in.

## 4. Blind comparison with the photographer

```
PROJECT_ID=<id from the project's address> npm run compare:voice
```

Open the dated folder under `experiments/brand-voice/output/`.

- Give her `blog-1.md` to `blog-3.md` and `carousel-1.md` to
  `carousel-3.md`, and `review.md`.
- **Do not open `key.json`, and do not let her see it, until she has
  finished.** If you know which version is which, your face will tell her.
- Do not explain what differs between the versions.

Record, for each of the six files:

| | Would publish as is? | What needs changing | Editing needed (none / light / heavy / start over) | Sounds like us (1 to 5) |
| --- | --- | --- | --- | --- |
| blog-1 | | | | |
| blog-2 | | | | |
| blog-3 | | | | |
| carousel-1 | | | | |
| carousel-2 | | | | |
| carousel-3 | | | | |

Then open `key.json` and add which version each file was, plus the sample
names the program found.

## What to bring back

1. The profile as created and as approved (copy the fields; they contain no
   client facts if the checks above passed).
2. The filled-in tables from sections 2, 3 and 4.
3. The key.

Do not send client names or photos. Describe a carry-over as "a name from
sample 2" if it identifies a client.

## How to read the result

| Result | Meaning | Next |
| --- | --- | --- |
| Profile version preferred, no carry-over | The feature works as designed | Merge PR #3 |
| Full-samples version clearly preferred | The profile loses too much | Enrich the pattern fields before merging |
| No-profile version preferred, or no difference | The profile is not helping | Look at what she edited in section 2 first |
| Any carry-over in the profile version | The placeholder rule is not holding | Fix before any further use with real projects |

One wedding is an indication, not proof. Repeat on a second project before
treating the answer as settled.
