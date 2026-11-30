import type { Project } from "./types";

/**
 * Finds names and numbers in a draft that the photographer never supplied.
 *
 * This is a deliberately simple text check, not a fact checker. It flags
 * capitalised words (likely names of people, places and vendors) and numbers
 * (likely dates, counts and times) that do not appear anywhere in the
 * confirmed details, the photographer's notes, photo descriptions or the
 * project name.
 *
 * To keep false alarms down it does not judge capitalised words in Markdown
 * headings (title case), the first word of a sentence or of a quotation, or
 * a date written in a different form from the one supplied ("Oct 31, 2026"
 * also covers "October" and "10.31.26").
 *
 * Known limits: a made-up name that only ever appears in a heading or as the
 * lone first word of a sentence is not caught, numbers written as words are
 * not caught, and false statements made of known words are not caught.
 */

export interface Flag {
  phrase: string;
  kind: "name" | "number";
}

const WORD = /[A-Za-zÀ-ÖØ-öø-ÿ][A-Za-zÀ-ÖØ-öø-ÿ'’-]*|\d[\d,.:/-]*\d|\d/g;

// Capitalised words that are not names.
const IGNORED = new Set(["i", "i'm", "i'd", "i've", "i'll", "instagram", "ok"]);

const MONTHS = [
  ["january", "jan"],
  ["february", "feb"],
  ["march", "mar"],
  ["april", "apr"],
  ["may"],
  ["june", "jun"],
  ["july", "jul"],
  ["august", "aug"],
  ["september", "sep", "sept"],
  ["october", "oct"],
  ["november", "nov"],
  ["december", "dec"],
];

function normalise(word: string): string {
  return word
    .toLowerCase()
    .replace(/’/g, "'")
    .replace(/'s$/, "")
    .replace(/^'+|'+$/g, "");
}

/** "10.31.26" -> ["10", "31", "26"]; leading zeros are dropped. */
function numberParts(token: string): string[] {
  return token
    .split(/\D+/)
    .filter(Boolean)
    .map((part) => part.replace(/^0+(?=\d)/, ""));
}

/** Everything the photographer has supplied, as plain strings. */
export function knownText(project: Project): string[] {
  return [
    project.name,
    ...project.details.flatMap((d) => [d.label, d.value]),
    ...project.notes.map((n) => n.text),
    ...project.photos.map((p) => p.description),
    // What the photographer tagged in Lightroom or Resolve is theirs too.
    ...(project.sessions ?? []).flatMap((s) => s.photos.flatMap((p) => [...p.keywords, p.caption, p.title])),
    ...Object.values(project.namedPeople ?? {}).flat(),
  ].filter(Boolean);
}

export function findUnconfirmed(text: string, known: string[]): Flag[] {
  const knownWords = new Set<string>();
  const knownNumbers = new Set<string>();
  for (const source of known) {
    for (const match of source.matchAll(WORD)) {
      const token = match[0];
      if (/\d/.test(token)) {
        knownNumbers.add(token.replace(/\D/g, ""));
        for (const part of numberParts(token)) {
          knownNumbers.add(part);
          // A supplied year also covers its two-digit form.
          if (part.length === 4) knownNumbers.add(part.slice(2).replace(/^0+(?=\d)/, ""));
        }
      } else {
        const base = normalise(token);
        knownWords.add(base);
        // "Rosewood-Manor" should also make "Rosewood" known.
        for (const part of base.split("-")) knownWords.add(part);
      }
    }
  }
  // A month supplied in any form covers its other spellings and its number.
  MONTHS.forEach((forms, index) => {
    if (forms.some((form) => knownWords.has(form))) {
      for (const form of forms) knownWords.add(form);
      knownNumbers.add(String(index + 1));
    }
  });

  // Same length as the original, so positions line up with `text`.
  const clean = text.replace(/[*_#>`]/g, " ");

  const headings: [number, number][] = [];
  for (const match of text.matchAll(/^[ \t]{0,3}#{1,6}[ \t].*$/gm)) {
    headings.push([match.index, match.index + match[0].length]);
  }
  const inHeading = (position: number) => headings.some(([start, end]) => position >= start && position < end);

  const tokens = [...clean.matchAll(WORD)].map((match) => ({
    text: match[0],
    start: match.index,
    end: match.index + match[0].length,
  }));

  const flags: Flag[] = [];
  const seen = new Set<string>();
  const add = (phrase: string, kind: Flag["kind"]) => {
    const key = `${kind}:${phrase.toLowerCase()}`;
    if (!seen.has(key)) {
      seen.add(key);
      flags.push({ phrase, kind });
    }
  };

  const isCapitalised = (word: string) => /^[A-ZÀ-ÖØ-Þ]/.test(word);
  /** True when the capital letter is explained by position, not by being a name. */
  const startsSentence = (index: number) => {
    const upTo = clean.slice(0, tokens[index].start);
    if (/["“'‘(]$/.test(upTo)) return true; // first word of a quotation
    const before = upTo.replace(/[\s"'“”‘’(\[-]+$/, "");
    return before === "" || /[.!?:;]$/.test(before) || /\n\s*$/.test(upTo);
  };
  const isKnown = (word: string) => {
    const base = normalise(word);
    return (
      IGNORED.has(base) ||
      knownWords.has(base) ||
      base.split("-").every((part) => knownWords.has(part))
    );
  };

  let i = 0;
  while (i < tokens.length) {
    const token = tokens[i];

    if (/\d/.test(token.text)) {
      const whole = token.text.replace(/\D/g, "");
      const parts = numberParts(token.text);
      if (!knownNumbers.has(whole) && !parts.every((part) => knownNumbers.has(part))) {
        add(token.text, "number");
      }
      i += 1;
      continue;
    }

    // Headings are written in title case, so capitals there say nothing.
    if (!isCapitalised(token.text) || inHeading(token.start)) {
      i += 1;
      continue;
    }

    // Collect a run of capitalised words separated only by spaces.
    let j = i;
    while (
      j + 1 < tokens.length &&
      isCapitalised(tokens[j + 1].text) &&
      /^ +$/.test(clean.slice(tokens[j].end, tokens[j + 1].start))
    ) {
      j += 1;
    }

    // A lone sentence-opening word is skipped, and in a longer run the
    // opening word is only kept when it is itself known ("Maya Lopez" where
    // only "Maya" was supplied).
    let first = i;
    if (startsSentence(i) && (j === i || !isKnown(tokens[i].text))) first = i + 1;

    const run = tokens.slice(first, j + 1);
    const judged = startsSentence(i) ? tokens.slice(i + 1, j + 1) : run;
    if (run.length > 0 && judged.some((t) => !isKnown(t.text))) {
      add(clean.slice(run[0].start, run[run.length - 1].end), "name");
    }
    i = j + 1;
  }

  return flags;
}

/** Flags for a draft, minus any the photographer has chosen to ignore. */
export function findUnconfirmedInProject(project: Project, text: string): Flag[] {
  const ignored = new Set((project.ignoredFlags ?? []).map((phrase) => phrase.toLowerCase()));
  return findUnconfirmed(text, knownText(project)).filter((flag) => !ignored.has(flag.phrase.toLowerCase()));
}

/** The sentence a flagged phrase appears in, shortened around it, so the photographer can find it. */
export function contextOf(source: string, phrase: string): { before: string; after: string } | null {
  const sentences = source.split(/(?<=[.!?])\s+|\n+/);
  const sentence = sentences.find((s) => s.includes(phrase));
  if (!sentence) return null;
  const at = sentence.indexOf(phrase);
  const clip = (text: string, keepEnd: boolean) =>
    text.length <= 60 ? text : keepEnd ? `…${text.slice(-60).replace(/^\S*\s/, "")}` : `${text.slice(0, 60).replace(/\s\S*$/, "")}…`;
  return { before: clip(sentence.slice(0, at), true), after: clip(sentence.slice(at + phrase.length), false) };
}
