# One-question experiment

An experiment, kept apart from the application. It saves nothing to the
project.

## The question

If the app asks the photographer one good question about one photo, does
the answer make the writing better?

This is the first two steps of
`docs/plans/one-wedding-dialogue-experiment.md`. If the questions are not
worth answering, the later steps do not matter yet.

## Running it

Copy the project's id from its address in the browser: `/projects/<id>`.
From the project folder, run the same command twice.

```
PROJECT_ID=<id> npm run experiment:question
```

**First run.** The AI looks at the project's photos, confirmed details and
notes and prints one question about one photo. It creates a dated folder
under `output/` containing `question.md` and an empty `answer.txt`.

Type the photographer's answer into `answer.txt`, in her words, and save.

**Second run.** The narrative is written twice from the same inputs, once
without the answer and once with it. The folder gains `version-1.md`,
`version-2.md` (in a random order), `review.md` and `key.json`.

Fill in `review.md` before opening `key.json`.

If an approved brand voice profile exists, both versions use it, so the
only difference between them is the answer.

## What a good result looks like

- She says the question was worth answering and was about the right photo.
- She picks the version that used her answer without knowing which it is.
- That version says nothing beyond what she told it.

## Limits

- One question on one wedding could be luck. Run it on three weddings.
- A project with photo descriptions already filled in leaves less to ask.
  That is fine; note it.
- Everything under `output/` is git-ignored. It contains her words and
  client details. Do not commit it.
- If the first run prints "PLACEHOLDER WRITER", there is no AI key and the
  result means nothing.
