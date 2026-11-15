import type { Project } from "./types";

/**
 * Finds names and numbers in a draft that the photographer never supplied.
 *
 * This is a deliberately simple text check, not a fact checker. It flags
 * capitalised words (likely names of people, places and vendors) and numbers
 * (likely dates, counts and times) that do not appear anywhere in the
 * confirmed details, the photographer's notes, photo descriptions or the
 * project name. Known limits: a made-up name that is the first word of a
 * sentence and stands alone is not caught, and numbers written as words
 * ("two hundred guests") are not caught.
 */

export interface Flag {
  phrase: string;
  kind: "name" | "number";
}

const WORD = /[A-Za-zÀ-ÖØ-öø-ÿ][A-Za-zÀ-ÖØ-öø-ÿ'’-]*|\d[\d,.:/-]*\d|\d/g;

// Capitalised words that are not names.
const IGNORED = new Set(["i", "i'm", "i'd", "i've", "i'll", "instagram", "ok"]);

function normalise(word: string): string {
  return word
    .toLowerCase()
    .replace(/’/g, "'")
    .replace(/'s$/, "")
    .replace(/^'+|'+$/g, "");
}

function digits(token: string): string {
  return token.replace(/\D/g, "");
}

/** Everything the photographer has supplied, as plain strings. */
export function knownText(project: Project): string[] {
  return [
    project.name,
    ...project.details.flatMap((d) => [d.label, d.value]),
    ...project.notes.map((n) => n.text),
    ...project.photos.map((p) => p.description),
  ].filter(Boolean);
}

export function findUnconfirmed(text: string, known: string[]): Flag[] {
  const knownWords = new Set<string>();
  const knownNumbers = new Set<string>();
  for (const source of known) {
    for (const match of source.matchAll(WORD)) {
      const token = match[0];
      if (/\d/.test(token)) knownNumbers.add(digits(token));
      else {
        knownWords.add(normalise(token));
        // "Rosewood-Manor" should also make "Rosewood" known.
        for (const part of normalise(token).split("-")) knownWords.add(part);
      }
    }
  }

  const clean = text.replace(/[*_#>`]/g, " ");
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
  const startsSentence = (index: number) => {
    const before = clean.slice(0, tokens[index].start).replace(/[\s"'“”‘’(\[-]+$/, "");
    return before === "" || /[.!?:;\n]$/.test(before) || /\n\s*$/.test(clean.slice(0, tokens[index].start));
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
      if (!knownNumbers.has(digits(token.text))) add(token.text, "number");
      i += 1;
      continue;
    }

    if (!isCapitalised(token.text)) {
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

    // The first word of a sentence is capitalised whether or not it is a
    // name. A lone sentence-opening word is therefore skipped, and in a
    // longer run the opening word is only kept when it is itself known
    // ("Maya Lopez" where only "Maya" was supplied).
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

export function findUnconfirmedInProject(project: Project, text: string): Flag[] {
  return findUnconfirmed(text, knownText(project));
}
