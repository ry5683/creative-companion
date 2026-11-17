# Brand voice comparison

An experiment, kept apart from the application.

## The question

Does an approved voice profile make drafts sound like the studio, without
carrying facts over from the studio's older writing?

Each run writes the blog post and the carousel for one project three ways,
from the same approved narrative and the same facts:

| Version | Style guidance |
| --- | --- |
| none | None. What the app does without a profile. |
| profile | The approved voice profile. What the app does with one. |
| samples | The full writing samples in the prompt. The app never does this; it is here to show whether the profile loses anything. |

## Running it

1. In the app, approve a brand voice profile (Brand voice page) and approve
   the narrative of the project you want to test.
2. Copy the project's id from its address: `/projects/<id>`.
3. From the project folder:

```
PROJECT_ID=<id> npm run compare:voice
```

This makes six AI requests. The carousel requests include the project's
photos, as they do in the app.

## Judging

The run writes `blog-1.md` to `blog-3.md`, `carousel-1.md` to
`carousel-3.md`, `review.md` and `key.json` into a dated folder under
`output/`, which is git-ignored. The order is shuffled.

Fill in `review.md` first. Then open `key.json`, which says which version
is which and lists any names or years from the samples that a program found
in each one. The program only catches exact words, so the human read for
borrowed facts matters more.

One wedding proves little. Repeat with two or three projects before
deciding.
