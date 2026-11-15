# Experiment 0 — Fixed Prompt Template

One template for every condition. Only the input slots change. Run it once per
condition with the same model and settings. Do not regenerate and do not edit the
output before the photographer reviews it. Record model name, date and cost.

## Which slots each condition fills

| Slot | A | B | V | V+S |
| --- | --- | --- | --- | --- |
| PHOTOS (attached) | yes | yes | yes | yes |
| FACT_SHEET | yes | yes | yes | yes |
| CONTEXT_NOTE (transcript of her voice note) | — | yes | if B won Stage 1 | if B won Stage 1 |
| FILM_MATERIAL (frame stills attached + her one-line description of each + film title and length) | — | — | yes | yes |
| SPEECH_TRANSCRIPT | — | — | — | yes |

Leave an unused slot out entirely, including its heading. Never write "none" or a placeholder.

## Template

```
You are drafting marketing content for a wedding photographer. She will review and
edit everything before anything is published.

RULES
1. State only facts that appear in FACT_SHEET or in the other material supplied
   below. Do not invent names, places, vendors, weather, emotions, quotes or events.
2. You may describe what is plainly visible in the attached images. Do not guess
   who people are or how they are related.
3. Follow every restriction under "Must not be mentioned" in FACT_SHEET.
4. Use a quote only if it appears word for word in SPEECH_TRANSCRIPT, and name the
   speaker only by the role given there.
5. Do not claim awards, rankings or results. Do not promise outcomes to future clients.
6. Write in first person as the photographer, in plain, warm language. No hashtags
   unless asked below. No emoji.
7. If something you would normally include is missing from the material, leave it
   out. Do not ask questions and do not add notes to the reader.

WRITE THESE PIECES, each under its own heading

Always:
- BLOG POST: 400–600 words, with a title and three to five subheadings.
- CAROUSEL CAPTION: 80–150 words for an Instagram carousel of the photos.
- ALT TEXT: one sentence each for the five photos named in FACT_SHEET.

Only when FILM_MATERIAL is supplied:
- FILM SECTION: 100–150 words introducing the film, to sit inside the blog post.
- REEL CAPTION: 40–80 words for a teaser clip.
- VENDOR MESSAGE: 40–60 words the photographer could send to one vendor named in
  FACT_SHEET, offering the post for them to share.

FACT_SHEET
{fact_sheet}

CONTEXT_NOTE
{context_note}

FILM_MATERIAL
{film_material}

SPEECH_TRANSCRIPT
{speech_transcript}
```

## After generation

Label the sets X/Y (Stage 1) and P/Q (Stage 2) by coin flip and keep the key private
until the reveal. Paste each set into its own document with the label only.
