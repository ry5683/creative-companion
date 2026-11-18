# On-device transcription comparison

Which way of turning speech into text gets **names** right without the
audio leaving your Mac? It compares:

| Engine | Where it runs | Vocabulary help |
| --- | --- | --- |
| Apple DictationTranscriber | on the Mac | yes: run with and without, to see what it adds |
| Whisper large-v3-turbo (whisper.cpp) | on the Mac | a prompt listing the names |
| Parakeet v3 (parakeet-mlx) | on the Mac | none |
| ElevenLabs Scribe v3 | ElevenLabs' servers | keyterms, as the app sends them now |

ElevenLabs is the baseline to beat. Only these fictional clips go to it, and
the app's usual delete request follows each one.

The score that decides it is **names right**. A misspelled name in a draft is
a factual error the photographer has to catch; a dropped "um" is not.

## 1. Install the engines (once, about 2.5 GB)

```
npm run setup:transcription
```

It reports each engine as ready or not ready, with what to do. You need the
Command Line Tools (`xcode-select --install`) and Homebrew (https://brew.sh).
The comparison skips anything that is not ready, so you can start with what works.

## 2. Record the ten clips (about ten minutes)

Use the microphone you would really use while editing, probably the
MacBook's own. In **QuickTime Player**: File → New Audio Recording, record,
then save into `experiments/transcription-compare/recordings/` as
`clip-01.m4a`, `clip-02.m4a`, and so on. Voice Memos works too if you drag
the recording into that folder and rename it.

Pronounce the names the way you would naturally. If you are not sure how a
name sounds, say it your best way: that is the realistic test.

**clip-01** (Read it word for word, at your normal pace.)

> Juhi and Aman got married under a mandap covered in marigolds. The baraat came down the street with a dhol player, and Aman's cousins carried him the last few steps.

**clip-02** (Read it word for word, at your normal pace.)

> Maricel's grandmother, her Lola, pinned the veil herself. Joaquín wore a barong his father had worn at his own wedding, and it still fit.

**clip-03** (Read it word for word, at your normal pace.)

> Siobhan and Oluwaseun had the ceremony at the Larkspur Boathouse. Oluwaseun's sister Adaeze gave the first toast and made everyone stand up for it.

**clip-04** (Read it word for word, at your normal pace.)

> We culled the whole gallery in Aftershoot, edited in Lightroom, and delivered it through Pic-Time the following week. Ximena asked for the sangeet photos first.

**clip-05** (Read it word for word, at your normal pace.)

> Thanh and Malik met at a climbing gym in Temecula. Malik's mom Noor cried during the vows and then laughed at herself for crying.

**clip-06** (Read it word for word, at your normal pace.)

> The mehndi was the night before. Saoirse sat with Juhi for three hours while the artist worked, and they never stopped talking.

**clip-07** (Read it word for word **with music playing** from your speakers at the volume you edit with.)

> During the first dance, Joaquín forgot the steps and Maricel just kept leading. By the end the whole floor was clapping along.

**clip-08** (Read it word for word **with music playing** from your speakers at the volume you edit with.)

> Adaeze grabbed the microphone after dinner and sang to Siobhan in Igbo, and Oluwaseun's aunties joined in from the back.

**clip-09** (**Don't read.** Talk about it in your own words.)

> In your own words, as if telling a friend: describe Juhi and Aman's baraat arriving at the mandap. Say all three of those words at least once.

**clip-10** (**Don't read.** Talk about it in your own words.)

> In your own words: say what you liked about Thanh and Malik's wedding in Temecula, and mention Noor. Pause, say 'um', restart a sentence, the way you really talk.

## 3. Run it

```
npm run compare:transcription
```

Then open the `results.md` it names. The first clip per engine is slow
because the model loads; speed is the median, so that one does not count much.

## Reading the result

- **Names right** across all clips is the headline. Then check the music and
  natural-speech columns: that is closest to talking while editing.
- "Apple, with vocabulary" against "Apple, no vocabulary" shows whether
  giving it the project's names helps.
- An on-device engine within a name or two of ElevenLabs is good enough to
  consider. One that is clearly worse means the vendor question still matters.
- Ten clips from one speaker is a first look, not a verdict. If two engines
  are close, record a second set (or have someone else read the same script)
  before deciding.

The Apple helper (`apple-dictation.swift`) was written from Apple's
documentation and could not be compiled before it was committed. If setup
says it did not compile, paste the error from the log it names.
