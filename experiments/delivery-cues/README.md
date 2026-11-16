# Delivery-cue experiment (B1)

This is an experiment, kept apart from the application. Nothing here runs
when the app runs, and the app never sends sounds, pauses or timing to the
writing model.

## The question

Does the writing improve when the model is told where the speaker laughed
or fell silent, compared with the transcript alone?

| Version | The model receives |
| --- | --- |
| A | Confirmed details and the transcript |
| B1 | The same, plus observations of delivery |

An observation states what a machine detected and where, for example
"Sound detected at 0:01: laughs, after the words ...". It never says what
anyone felt, and the model is told not to mention the observations or to
describe feelings because of them.

## Before using a real recording

- This script reads an audio file from disk, so the recording has been
  kept. That needs the speaker's explicit consent, separate from the
  consent to use voice notes in the app.
- The recording is sent to ElevenLabs and the transcript to Anthropic,
  under the same terms described in the main README.
- Delete the audio file when the comparison is done.
- Everything under `output/` is git-ignored. Do not commit recordings,
  transcripts or results.

## Running it

From the project folder:

```
node experiments/delivery-cues/run.mjs --sample
node experiments/delivery-cues/run.mjs --audio ~/Desktop/note.m4a --details details.txt
```

`--sample` uses a made-up transcript, needs no keys and sends nothing. It
writes the transcript, the observations and both prompts so you can see
exactly what each version would receive.

A real run writes `version-1.md` and `version-2.md` in a random order.
Read both, decide which is better and note why, then open `key.json`.

## Judging

For each pair, record: which version reads more like the photographer;
whether either states a feeling the notes did not; whether either mentions
laughter or pauses directly (it should not). One pair proves little. Aim
for at least five recordings before drawing a conclusion.
