/**
 * What the companion notices in a draft's text: typos, the same word twice,
 * stray or missing spaces, a sentence that starts lowercase, a pile of
 * exclamation marks, salesy phrases, and more than 5 hashtags. Ported from
 * the prototype's live checks (v40 `checks()`).
 *
 * Each finding can fix itself: `fix(text)` returns the text with it fixed.
 * `mark` is the exact words it's about, so the page can underline them and
 * the spotlight can sit right on them.
 */

export type CheckKind = "typo" | "tone";

export interface Check {
  /** Stable for the same finding, so "Not now" sticks. */
  id: string;
  kind: CheckKind;
  /** The exact words, when it's about one spot. */
  mark?: string;
  /** What he says first. */
  say: string;
  /** One more line. */
  text: string;
  /** The button that fixes it. */
  button: string;
  fix: (text: string) => string;
}

/** Common misspellings, American spelling. */
const TYPOS: Record<string, string> = {
  expresso: "espresso",
  recieve: "receive",
  definately: "definitely",
  definetly: "definitely",
  seperate: "separate",
  accomodation: "accommodation",
  untill: "until",
  wierd: "weird",
  occured: "occurred",
  tommorow: "tomorrow",
  tomorow: "tomorrow",
  teh: "the",
  alot: "a lot",
  beleive: "believe",
  freind: "friend",
  freinds: "friends",
  neccessary: "necessary",
  occassion: "occasion",
  resturant: "restaurant",
  restaraunt: "restaurant",
  thier: "their",
  wich: "which",
  becuase: "because",
  beacuse: "because",
  realy: "really",
  beatiful: "beautiful",
  beautifull: "beautiful",
  begining: "beginning",
  calender: "calendar",
  cappucino: "cappuccino",
  capuccino: "cappuccino",
  expecially: "especially",
  excercise: "exercise",
  foward: "forward",
  garantee: "guarantee",
  independant: "independent",
  knowlege: "knowledge",
  noticable: "noticeable",
  reccomend: "recommend",
  recomend: "recommend",
  suprise: "surprise",
  truely: "truly",
  photograpy: "photography",
  photographey: "photography",
  potrait: "portrait",
  portait: "portrait",
  grammer: "grammar",
  absolutly: "absolutely",
  adress: "address",
  arguement: "argument",
  basicly: "basically",
  buisness: "business",
  bussiness: "business",
  commited: "committed",
  concious: "conscious",
  dissapoint: "disappoint",
  embarass: "embarrass",
  enviroment: "environment",
  existance: "existence",
  familar: "familiar",
  finaly: "finally",
  goverment: "government",
  happend: "happened",
  hapy: "happy",
  immediatly: "immediately",
  intresting: "interesting",
  jewelery: "jewelry",
  lenght: "length",
  lisence: "license",
  mispell: "misspell",
  occurence: "occurrence",
  oppurtunity: "opportunity",
  persue: "pursue",
  posible: "possible",
  prefered: "preferred",
  probaly: "probably",
  recieved: "received",
  remeber: "remember",
  sucess: "success",
  succesful: "successful",
  sincerly: "sincerely",
  speach: "speech",
  stong: "strong",
  suposed: "supposed",
  tounge: "tongue",
  tonite: "tonight",
  wether: "whether",
  wendesday: "Wednesday",
  wensday: "Wednesday",
  febuary: "February",
  septmber: "September",
  saterday: "Saturday",
  saturdy: "Saturday",
  freindly: "friendly",
  openning: "opening",
  shoping: "shopping",
  coffe: "coffee",
  cofee: "coffee",
  espreso: "espresso",
  expreso: "espresso",
  lattee: "latte",
  resteraunt: "restaurant",
  dalias: "dahlias",
  dahlais: "dahlias",
  flowres: "flowers",
  boquet: "bouquet",
  bouqet: "bouquet",
  motorcyle: "motorcycle",
  resoration: "restoration",
  palce: "place",
  adn: "and",
  hte: "the",
  taht: "that",
  waht: "what",
  yuo: "you",
  becasue: "because",
  tehre: "there",
  thats: "that's",
  dont: "don't",
  cant: "can't",
  wont: "won't",
  didnt: "didn't",
  doesnt: "doesn't",
  isnt: "isn't",
  youre: "you're",
  theyre: "they're",
  im: "I'm",
  ive: "I've",
};

const SALESY =
  /\b(buy now|limited time( only)?|don't miss( out)?|act fast|hurry|best (deal|price) ever|click the link)\b/i;
/** Doubled on purpose often enough ("had had", "so so") to leave alone. */
const DOUBLE_OK = /^(that|had|ha|no|very|so|bye)$/i;

const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/**
 * Everything worth a word in this text, in order: typos first, then tone.
 * `script` is for a reel's script (lowercase starts are fine there).
 */
export function checkText(text: string, options: { script?: boolean } = {}): Check[] {
  const out: Check[] = [];
  const seen = new Set<string>();
  for (const match of text.matchAll(/[A-Za-z']+/g)) {
    const word = match[0];
    const lower = word.toLowerCase();
    // Own entries only: "constructor" is not a typo.
    const right = Object.hasOwn(TYPOS, lower) ? TYPOS[lower] : undefined;
    if (!right || seen.has(lower)) continue;
    seen.add(lower);
    const fixed = word[0] !== word[0].toLowerCase() ? right[0].toUpperCase() + right.slice(1) : right;
    out.push({
      id: `typo:${lower}`,
      kind: "typo",
      mark: word,
      say: `“${word}” looks like a typo.`,
      text: `It should be “${fixed}”.`,
      button: "Fix it",
      // Every spelling of it, each keeping its own capital.
      fix: (t) =>
        t.replace(new RegExp(`(^|[^A-Za-z'])(${escape(word)})(?![A-Za-z'])`, "gi"), (_, lead: string, found: string) =>
          lead + (found[0] !== found[0].toLowerCase() ? right[0].toUpperCase() + right.slice(1) : right),
        ),
    });
  }

  // The first doubled pair that isn't one of the allowed ones ("had had").
  const twice = [...text.matchAll(/\b([A-Za-z]+)[^\S\n]+\1\b/gi)].find((m) => !DOUBLE_OK.test(m[1]));
  if (twice) {
    const [both, one] = twice;
    out.push({
      id: `twice:${one.toLowerCase()}`,
      kind: "typo",
      mark: both,
      say: "Same word twice.",
      text: `“${both}” has the same word twice.`,
      button: "Remove one",
      fix: (t) => t.replace(both, one),
    });
  }

  if (/[^\S\n]{2,}|[^\S\n]([,.!?])/.test(text)) {
    out.push({
      id: "spaces",
      kind: "typo",
      say: "A few stray spaces.",
      text: "There are extra spaces in here.",
      button: "Tidy them",
      fix: (t) => t.replace(/[^\S\n]{2,}/g, " ").replace(/[^\S\n]([,.!?])/g, "$1"),
    });
  }

  // A web address may start lowercase; keep looking past it.
  const isUrl = (t: string, at: number) => /^[a-z]+\.(com|co|app)/.test(t.slice(at));
  const low = [...text.matchAll(/(^|[.!?]\s+)([a-z])/g)].find((m) => !isUrl(text, m.index + m[1].length));
  if (!options.script && low) {
    out.push({
      id: "lowercase",
      kind: "typo",
      say: "A sentence starts lowercase.",
      text: "One of the sentences starts with a lowercase letter.",
      button: "Fix it",
      fix: (t) => t.replace(/(^|[.!?]\s+)([a-z])/g, (m, a: string, b: string, at: number) => (isUrl(t, at + a.length) ? m : a + b.toUpperCase())),
    });
  }

  const missing = /[a-z][!?,]+(?=[A-Za-z])|[a-z]\.(?=[A-Z])/.exec(text);
  if (missing) {
    // The whole words either side ("lovely.Next"), so the mark lands on them.
    let from = missing.index;
    let to = missing.index + missing[0].length;
    while (from > 0 && /[A-Za-z']/.test(text[from - 1])) from--;
    while (to < text.length && /[A-Za-z']/.test(text[to])) to++;
    out.push({
      id: "missing-space",
      kind: "typo",
      mark: text.slice(from, to),
      say: "A space went missing.",
      text: "There's a missing space after a period or comma.",
      button: "Add it",
      fix: (t) => t.replace(/([a-z][!?,]+)(?=[A-Za-z])/g, "$1 ").replace(/([a-z]\.)(?=[A-Z])/g, "$1 "),
    });
  }

  const bangs = (text.match(/!/g) ?? []).length;
  if (bangs >= 3) {
    out.push({
      id: "exclamations",
      kind: "tone",
      say: "That's a lot of exclamation marks.",
      text: `${bangs} of them. One usually does it.`,
      button: "Keep just one",
      fix: (t) => {
        let n = 0;
        return t.replace(/!+/g, () => (n++ ? "." : "!"));
      },
    });
  }

  const sales = SALESY.exec(text);
  if (sales) {
    const phrase = sales[0];
    out.push({
      id: `salesy:${phrase.toLowerCase()}`,
      kind: "tone",
      mark: phrase,
      say: "This bit sounds salesy.",
      text: `“${phrase}” sounds more like an ad than like you.`,
      button: "Take it out",
      fix: (t) =>
        t
          // Its own sentence ("Buy now!") goes with its punctuation; inside a sentence, just the words.
          .replace(new RegExp(`(^|[.!?]\\s+)${escape(phrase)}[.!?]+[^\\S\\n]*`), "$1")
          .replace(phrase, "")
          .replace(/[^\S\n]{2,}/g, " ")
          .replace(/[^\S\n]+([.!?,])/g, "$1")
          .replace(/([.!?])[.!?,]+/g, "$1")
          .trim(),
    });
  }

  // Hashtags in any script (#café, #東京).
  const tags = text.match(/#[\p{L}\p{N}_]+/gu) ?? [];
  if (tags.length > 5) {
    out.push({
      id: "hashtags",
      kind: "tone",
      say: "Lots of hashtags.",
      text: `${tags.length} hashtags. Posts tend to do better with 5 or fewer.`,
      button: "Keep the first 5",
      fix: (t) => {
        let n = 0;
        return t.replace(/\s*#[\p{L}\p{N}_]+/gu, (m) => (++n > 5 ? "" : m));
      },
    });
  }
  return out;
}

/**
 * Between the fields of one draft (a caption and its slides, a title and its
 * body). Each field is checked and fixed on its own, so a field's first word
 * is a sentence start and no fix can reach across into the next field.
 */
export const PART_JOIN = "\n\u2063\n";

/** Options for every field alike, or one per field (a reel's script lines start lowercase). */
export type PartOptions = { script?: boolean } | { script?: boolean }[];

/**
 * The findings in a draft made of fields joined with PART_JOIN: each field
 * checked by itself, the same finding in several fields listed once (typos
 * first), and its fix applied in every field that has it.
 */
export function checkParts(text: string, options: PartOptions = {}): Check[] {
  const parts = text.split(PART_JOIN);
  const of = (i: number) => (Array.isArray(options) ? (options[i] ?? {}) : options);
  if (parts.length === 1) return checkText(text, of(0));
  const found = new Map<string, Check>();
  for (const [i, part] of parts.entries()) {
    for (const check of checkText(part, of(i))) {
      if (found.has(check.id)) continue;
      found.set(check.id, {
        ...check,
        fix: (t) =>
          t
            .split(PART_JOIN)
            .map((field, j) => checkText(field, of(j)).find((c) => c.id === check.id)?.fix(field) ?? field)
            .join(PART_JOIN),
      });
    }
  }
  const all = [...found.values()];
  return [...all.filter((c) => c.kind === "typo"), ...all.filter((c) => c.kind !== "typo")];
}

/**
 * Fix all: fixes one finding at a time and checks again, since one fix can
 * change what the next one finds (taking out "Buy now!" can leave stray
 * spaces). `keep` picks which findings may be fixed. Returns the text and
 * each fix with the text before and after it, in order.
 */
export function fixEverything(
  text: string,
  keep: (check: Check) => boolean = () => true,
  options: PartOptions = {},
): { text: string; fixed: Check[]; steps: { check: Check; before: string; after: string }[] } {
  const steps: { check: Check; before: string; after: string }[] = [];
  const skip = new Set<string>();
  // Every text seen so far: two fixes undoing each other would go round forever.
  const seen = new Set<string>([text]);
  let out = text;
  for (;;) {
    const next = checkParts(out, options).find((c) => keep(c) && !skip.has(c.id));
    if (!next) break;
    const after = next.fix(out);
    // A fix that changes nothing, or brings back an earlier text, is left alone.
    if (seen.has(after)) {
      skip.add(next.id);
      continue;
    }
    seen.add(after);
    steps.push({ check: next, before: out, after });
    out = after;
  }
  return { text: out, fixed: steps.map((s) => s.check), steps };
}

/** The family a finding belongs to ("typo:expresso" is a spelling fix), for "Stop suggesting this". */
export function familyOf(checkId: string): string {
  return checkId.split(":")[0];
}

/** What each family is called in the suggestions log and in settings. */
export const FAMILY_NAMES: Record<string, string> = {
  typo: "Spelling fixes",
  twice: "Doubled words",
  spaces: "Stray spaces",
  lowercase: "Capital letters at the start of sentences",
  "missing-space": "Missing spaces",
  exclamations: "Too many exclamation marks",
  salesy: "Salesy phrases",
  hashtags: "Too many hashtags",
  captions: "Burned-in captions on TikToks",
};

/** Words and the runs between them, so matching never splits a word. */
function tokens(text: string): string[] {
  return text.match(/[\p{L}\p{N}']+|[^\p{L}\p{N}']+/gu) ?? [];
}

type Hunk = { at: number; removed: string[]; added: string[]; end: number };

/** Where `after` differs from `before`, token by token (a fix changes a few words). */
function hunks(beforeAll: string[], afterAll: string[]): Hunk[] | null {
  // Same start and end are left out, so a long blog post compares only the middle that changed.
  let p = 0;
  while (p < beforeAll.length && p < afterAll.length && beforeAll[p] === afterAll[p]) p++;
  let q = 0;
  while (q < beforeAll.length - p && q < afterAll.length - p && beforeAll[beforeAll.length - 1 - q] === afterAll[afterAll.length - 1 - q]) q++;
  const before = beforeAll.slice(p, beforeAll.length - q);
  const after = afterAll.slice(p, afterAll.length - q);
  return middleHunks(before, after)?.map((h) => ({ ...h, at: h.at + p, end: h.end + p })) ?? null;
}

function middleHunks(before: string[], after: string[]): Hunk[] | null {
  const n = before.length;
  const m = after.length;
  // Far apart changes in a very long post: too big to compare here.
  if (n * m > 4_000_000) return null;
  // Longest common subsequence, from the end.
  const lcs: Uint16Array[] = Array.from({ length: n + 1 }, () => new Uint16Array(m + 1));
  for (let i = n - 1; i >= 0; i--) {
    for (let j = m - 1; j >= 0; j--) {
      lcs[i][j] = before[i] === after[j] ? lcs[i + 1][j + 1] + 1 : Math.max(lcs[i + 1][j], lcs[i][j + 1]);
    }
  }
  const out: Hunk[] = [];
  let i = 0;
  let j = 0;
  let open: Hunk | null = null;
  const close = () => {
    if (open) {
      open.end = j;
      out.push(open);
      open = null;
    }
  };
  while (i < n || j < m) {
    if (i < n && j < m && before[i] === after[j]) {
      close();
      i++;
      j++;
    } else if (j < m && (i === n || lcs[i][j + 1] >= lcs[i + 1][j])) {
      open ??= { at: j, removed: [], added: [], end: j };
      open.added.push(after[j++]);
    } else {
      open ??= { at: j, removed: [], added: [], end: j };
      open.removed.push(before[i++]);
    }
  }
  close();
  return out;
}

/** Every place `needle` appears in `hay`, as whole tokens. */
function findAll(hay: string[], needle: string[]): number[] {
  const found: number[] = [];
  for (let k = 0; k + needle.length <= hay.length; k++) {
    let ok = true;
    for (let t = 0; t < needle.length && ok; t++) ok = hay[k + t] === needle[t];
    if (ok) found.push(k);
  }
  return found;
}

/**
 * Takes one change back out of text that may have been edited since. Each
 * part he changed (a fix can change a word in several places) is found by
 * itself with the words around it as he left them, and swapped back; edits
 * between the parts are kept. Null when any part can't be found exactly
 * once: then the change is gone, and nothing else gets touched.
 */
export function undoChange(current: string, before: string, after: string): string | null {
  if (current === after) return before;
  const b = tokens(before);
  const a = tokens(after);
  const c = tokens(current);
  const swaps: { from: number; to: number; put: string[] }[] = [];
  const isWord = (t: string) => /[\p{L}\p{N}]/u.test(t);
  const changes = hunks(b, a);
  if (!changes?.length) return null;
  for (const h of changes) {
    // If the words he put in now show up a different number of times than
    // he left them, one was edited away or written anew, and an anchor can
    // land on the wrong one ("hot espresso" written since). Leave it be.
    const put = h.added.filter(isWord);
    if (put.length && findAll(c, h.added).length !== findAll(a, h.added).length) return null;
    let placed: { from: number; to: number } | null = null;
    // The fewest words around it, as he left them, that pin it to one place.
    // The same word somewhere else, or in a sentence written since, is not
    // the one he changed, so it always needs a neighbor as he left it: a
    // word on one side (or the start or end of the text), and for a
    // removal a word on each side, so nothing lands somewhere new.
    search: for (let total = 0; total <= 12; total++) {
      for (let l = 0; l <= total; l++) {
        const r = total - l;
        if (h.at - l < 0 || h.end + r > a.length) continue;
        const left = a.slice(h.at - l, h.at);
        const right = a.slice(h.end, h.end + r);
        const leftOk = left.some(isWord) || h.at - l === 0;
        const rightOk = right.some(isWord) || h.end + r === a.length;
        const anchored = h.added.some(isWord) ? leftOk || rightOk : leftOk && rightOk;
        if (!anchored) continue;
        const needle = [...left, ...h.added, ...right];
        // The start or end of the text only counts if it's still the start or end.
        const at = findAll(c, needle).filter(
          (k) => (left.some(isWord) || h.at - l !== 0 || k === 0) && (right.some(isWord) || h.end + r !== a.length || k + needle.length === c.length),
        );
        if (at.length === 1) {
          placed = { from: at[0] + l, to: at[0] + l + h.added.length };
          break search;
        }
      }
    }
    if (!placed) return null;
    swaps.push({ ...placed, put: h.removed });
  }
  // Right to left, so earlier places stay put.
  swaps.sort((x, y) => y.from - x.from);
  for (let k = 1; k < swaps.length; k++) if (swaps[k].to > swaps[k - 1].from) return null;
  const out = [...c];
  for (const s of swaps) out.splice(s.from, s.to - s.from, ...s.put);
  return out.join("");
}
