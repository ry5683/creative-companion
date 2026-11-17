# Proposed experiment: one question, one answer, one correction

Status: **proposal only.** Nothing here is built.

## What it is for

The larger product asks useful questions, uses the answers, takes natural
corrections and remembers what it is told to remember. Each of those can
fail on its own. This tests them one at a time on a single wedding, in the
cheapest order, so a failure early saves building the later parts.

## The five steps

| Step | What happens | Passes when | Needs building |
| --- | --- | --- | --- |
| 1. One question | The model sees the photos, selection and notes and proposes one question tied to one named photo | She says it is worth answering, and can answer in a sentence or two | A script only |
| 2. Use the answer | Her answer is added as a note tied to that photo and one draft is regenerated | In a blind before/after she prefers the new draft, and it states nothing beyond her answer | A script only |
| 3. A correction | She says "keep the writing, change the photos" | Slide photos change; every caption and the post caption are identical character for character | Partial regeneration (small) |
| 4. Preserve approved parts | The same correction is applied while the blog and narrative are approved | Approved blog and narrative are untouched and still approved | Covered by step 3 |
| 5. Carry a preference | She confirms one preference to remember; it is applied to a different wedding | In a blind with/without she prefers the version using it, and no fact travels with it | A place to store preferences |

## Rules for the question (step 1)

- About something the photos cannot show: who someone is, what was said,
  what happened just before or after.
- Tied to one photo, named by its position.
- Never presumes a feeling. "What was happening here?" is allowed; "How
  moved were you when…" is not.
- One question, not a list. She may skip it.

## Three kinds of thing she can tell it

Everything she says is sorted into exactly one of these, and she is shown
the sorting and can change it.

| Kind | Example | Lives | Lasts |
| --- | --- | --- | --- |
| Project fact | "That is her grandfather" | This project's details or notes | This wedding only |
| One-time instruction | "Keep the writing, change the photos" | Nowhere; applied once | This draft only |
| Remembered preference | "Never open with the weather. Remember that." | Studio-wide, beside the voice profile | Until she removes it |

The default is never "remembered". Something becomes a preference only when
she says so in words ("always", "never", "remember"), and she confirms it.
A preference describes how to write. It may not contain a name, place or
event, and the same borrowed-name check used on the voice profile applies.

## Dependencies

- A real AI key. Placeholder results prove nothing here.
- Two weddings with photos and notes: one for steps 1 to 4, a different one
  for step 5.
- About 40 minutes of the photographer's time in total, which can be split.
- Brand voice validated first. Otherwise a better draft in step 2 cannot be
  told apart from a better voice.
- Step 5 can reuse the voice profile's storage. No new infrastructure.

## Smallest first experiment

**Steps 1 and 2 only, as a script outside the app.** One wedding, one
question, one answer, one regenerated draft, one blind comparison. About 15
minutes of her time and no change to the application.

Run it on three different weddings if possible: question quality will vary
with the photos, and one good question could be luck.

If the questions are not worth answering, steps 3 to 5 do not matter yet
and the work should go into the questions.

## Kept separate, with what each depends on

| Investigation | Depends on | Why it waits |
| --- | --- | --- |
| Lightroom Classic integration | A Mac with Lightroom Classic 15.6. See `lightroom-probe.md`. | Access not confirmed |
| Desktop voice overlay | A desktop shell (a new kind of app, not a web page), always-on-top window and microphone permissions; voice notes proven in live use; step 1 above | The overlay is a container. It needs something worth asking first. |
| Camera or screen interpretation | A decision on what is captured and when, explicit consent each time, and a check of what the provider keeps | Largest privacy surface of anything proposed |
| Experimental creative options | Brand voice validated | Options should vary the idea, not the voice |
