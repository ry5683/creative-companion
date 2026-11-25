/**
 * Finds words in a transcript that look like a name from the project but
 * do not match it: "Marisol" when the project has "Maricel", "Sanjit" when
 * it has "sangeet". These are shown for the creator to check. Nothing is
 * ever corrected automatically, because "Marisol" might be a real guest.
 *
 * Only the current project's names are used. Pure: runs in the browser.
 */

export interface NearMiss {
  /** Character offsets of the suspect text in the transcript. */
  start: number;
  end: number;
  /** The text as transcribed. */
  heard: string;
  /** The project name it looks like. */
  suggestion: string;
}

/** Common English words are never flagged: "man" is not a misheard "Aman". */
const COMMON = new Set(
  `a about after again all also am an and any are as at back be been before being but by can come could day did do
  does done down each even ever every first for from get go going good got had has have he her here him his how i if
  in into is it its just know last let like long look made make man many may me men more most much must my never new
  no nor not now of off old on one only or other our out over own people put said same saw say see she should so some
  still such take tan than that the their them then there these they thing think this those time to too two under up
  us use very want was way we well went were what when where which while who why will with would year yes yet you
  your shoot session client bride groom wedding ring rings dance danced dress cake vows love family mom dad mother father sister brother
  aunt uncle friend friends party night morning day toast music band floor table guests photo photos along noon
  moon soon room door poor floor sang song long among around between hand hands head heart`.split(/\s+/),
);

/** Lowercase, accents removed, letters and digits only. */
export function squash(text: string): string {
  return text
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/[^a-z0-9]/g, "");
}

/** A rough sound key: consonants that sound alike merged, vowels and h dropped after the first letter. */
export function soundKey(word: string): string {
  const s = squash(word)
    .replace(/ph/g, "f")
    .replace(/ck/g, "k")
    .replace(/c(?=[eiy])/g, "s")
    .replace(/c/g, "k")
    .replace(/q/g, "k")
    .replace(/x/g, "ks")
    .replace(/z/g, "s")
    .replace(/j/g, "g");
  if (!s) return "";
  const rest = s.slice(1).replace(/[aeiouyh]/g, "");
  return (s[0] + rest).replace(/(.)\1+/g, "$1");
}

export function editDistance(a: string, b: string): number {
  let previous = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    const current = [i];
    for (let j = 1; j <= b.length; j++) {
      current[j] = Math.min(previous[j] + 1, current[j - 1] + 1, previous[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    }
    previous = current;
  }
  return previous[b.length];
}

/** How alike a heard word is to a name word, 0 (unrelated) to 1 (the same once accents and case are ignored). */
function likeness(heard: string, name: string): number {
  const a = squash(heard);
  const b = squash(name);
  if (!a || !b) return 0;
  if (a === b) return 1;
  const ratio = editDistance(a, b) / Math.max(a.length, b.length);
  // Mishearings almost always keep the first sound: "Marisol" for Maricel, not "along" for barong.
  const sameStart = a[0] === b[0] || soundKey(a)[0] === soundKey(b)[0];
  if (sameStart && Math.min(a.length, b.length) >= 4 && ratio <= 0.34) return 1 - ratio;
  if (soundKey(a) === soundKey(b) && ratio <= 0.5) return 1 - ratio;
  return 0;
}

/** Each name split into words of three letters or more: "Larkspur Boathouse" gives two. */
function nameWords(names: string[]): string[] {
  const words = new Set<string>();
  for (const name of names) {
    for (const word of name.split(/[\s,]+/)) if (squash(word).length >= 3) words.add(word.replace(/[^\p{L}\p{N}'-]/gu, ""));
  }
  return [...words];
}

export function findNearMisses(text: string, names: string[]): NearMiss[] {
  const targets = nameWords(names);
  if (targets.length === 0) return [];
  const known = new Set(targets.map(squash));
  const words = [...text.matchAll(/[\p{L}\p{N}'’-]+/gu)].map((m) => ({ text: m[0], start: m.index!, end: m.index! + m[0].length }));
  const found: NearMiss[] = [];
  const taken = new Set<number>();

  // Two words that together spell a name: "Oluwa seun", "boat house".
  for (let i = 0; i + 1 < words.length; i++) {
    const joined = squash(words[i].text + words[i + 1].text);
    const name = targets.find((t) => squash(t) === joined && joined.length >= 5);
    if (name) {
      found.push({ start: words[i].start, end: words[i + 1].end, heard: text.slice(words[i].start, words[i + 1].end), suggestion: name });
      taken.add(i).add(i + 1);
    }
  }

  words.forEach((word, i) => {
    if (taken.has(i)) return;
    const plain = squash(word.text.replace(/['’]s$/i, ""));
    if (!plain || known.has(plain) || COMMON.has(plain)) return;
    let best: { name: string; score: number } | null = null;
    for (const name of targets) {
      const score = likeness(plain, name);
      if (score > 0 && score < 1 && (!best || score > best.score)) best = { name, score };
    }
    if (best) {
      const possessive = /['’]s$/i.test(word.text);
      const end = possessive ? word.end - 2 : word.end;
      found.push({ start: word.start, end, heard: text.slice(word.start, end), suggestion: best.name });
    }
  });
  return found.sort((a, b) => a.start - b.start);
}

/** Replaces one near miss with its suggestion. */
export function applySuggestion(text: string, miss: NearMiss): string {
  return text.slice(0, miss.start) + miss.suggestion + text.slice(miss.end);
}
