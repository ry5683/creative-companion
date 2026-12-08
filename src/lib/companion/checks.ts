import { isBritishFor, type Speller } from "./spell";
import { addSignOff, EMOJI_MAX, emojiIn, endsWithSignOff, MAX_HASHTAGS, type WritingRules } from "../writingRules";

/**
 * What the companion notices in a draft's text. Spelling and grammar first
 * (kind "typo": these hold an approval once): common typos, words the
 * dictionary doesn't know (lib/companion/spell.ts) and British spellings,
 * slips like "could of" or "a apple", a lone "i", doubled punctuation, the
 * same word twice, stray or missing spaces, a sentence that starts
 * lowercase. Then style (kind "tone"): a throat-clearing opening ("So,"),
 * wordy phrases, a pile of exclamation marks, salesy phrases, repeated or
 * spammy hashtags, more than 5 hashtags, and a post too long for a
 * platform you post to. On captions that get posted he also holds you to
 * your writing rules (Settings > Writing, lib/writingRules.ts): your hashtag
 * and emoji counts and your sign-off. Started from the prototype's live checks (v40 `checks()`).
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
  /** A word the dictionary doesn't know: he offers to add it to your words. */
  word?: string;
}

/** How one field is read. */
export interface FieldOptions {
  /** A reel's script line: may start lowercase, may be all lowercase on purpose. */
  script?: boolean;
  /** The social post's caption: checked against your platforms' length limits. */
  post?: boolean;
  /** A caption that gets posted (the social post's, the TikTok's): held to your writing rules. */
  rules?: boolean;
}

/** What he knows beyond the text itself. Everything is optional. */
export interface CheckContext {
  /** The dictionary, once it has loaded. Without it only the common typos are caught. */
  speller?: Speller | null;
  /** Words to leave alone, lowercase: yours (Add to my words) and this shoot's names. */
  known?: ReadonlySet<string>;
  /** The strictest length limit among the platforms you post to. */
  limit?: { name: string; chars: number };
  /** Your writing rules. Only captions that get posted (`rules: true`) are held to them. */
  rules?: WritingRules;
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
  thankyou: "thank you",
  everytime: "every time",
  eachother: "each other",
  aswell: "as well",
  infact: "in fact",
  noone: "no one",
  incase: "in case",
  atleast: "at least",
  alittle: "a little",
  irregardless: "regardless",
};

/** Grammar slips with one right answer. `to` gets the whole match and its groups. */
const SLIPS: { re: RegExp; to: (m: string, ...g: string[]) => string }[] = [
  { re: /\b(could|should|would|must|might)\s+of\b/gi, to: (_, a) => `${a} have` },
  { re: /\byour\s+welcome\b/gi, to: () => "you're welcome" },
  { re: /\bit['’]s\s+own\b/gi, to: () => "its own" },
  { re: /\bthere\s+own\b/gi, to: () => "their own" },
  { re: /\btheir\s+(is|are|was|were)\b/gi, to: (_, v) => `there ${v}` },
  { re: /\b(more|less|better|worse|rather|other|bigger|smaller|faster|slower|easier|harder|older|younger|longer|shorter|prettier|warmer|colder)\s+then\b/gi, to: (_, c) => `${c} than` },
  { re: /\b(is|are|was|were|am|['’]re)\s+suppose\s+to\b/gi, to: (_, v) => `${v} supposed to` },
  { re: /\bloose\s+(weight|track|sleep|touch)\b/gi, to: (_, w) => `lose ${w}` },
  { re: /\bfor\s+all\s+intensive\s+purposes\b/gi, to: () => "for all intents and purposes" },
  { re: /\bmake\s+due\b/gi, to: () => "make do" },
  { re: /\bsneak\s+peak\b/gi, to: () => "sneak peek" },
  { re: /\bpeaked\s+(my|your|his|her|their)\s+(interest|curiosity)\b/gi, to: (_, p, w) => `piqued ${p} ${w}` },
];

/** Wordy phrases and what they mean in fewer words. */
const WORDY: Record<string, string> = {
  "in order to": "to",
  "due to the fact that": "because",
  "at this point in time": "now",
  "very unique": "unique",
  "really unique": "unique",
  "added bonus": "bonus",
  "free gift": "gift",
  "end result": "result",
  "past history": "history",
  "each and every": "every",
  "completely finished": "finished",
  "absolutely essential": "essential",
  "the reason why is because": "because",
  "in the event that": "if",
  "close proximity": "proximity",
};

/** Openings that spend your first, most-read words clearing your throat. */
const THROAT = /^(so,|well,|ok(?:ay)?,?\s+so,?|hey,?\s+(?:guys|everyone|friends|y['’]all)[,!.]*|hi,?\s+(?:guys|everyone|friends|y['’]all)[,!.]*|hello,?\s+(?:guys|everyone|friends)[,!.]*)[^\S\n]*/i;

/** Hashtags that tell the algorithm (and people) it's a follow-for-follow account. */
const SPAM_TAGS = /^#(like4like|likeforlike|l4l|follow4follow|followforfollow|f4f|followme|tagsforlikes|likes4likes|likeforlikes|followback|instalike|instafollow|spam4spam|comment4comment|c4c)$/i;

/** "a" or "an": words that start with a vowel letter and a "you"/"w" sound, or a silent h. */
const SOUNDS_CONSONANT = /^(uni|use|usu|uti|ura|ure|uro|eu|ewe|one|once|ubiq|ufo|uga)/i;
const SILENT_H = /^(hour|honest|honor|heir|herb)/i;

/** Links and email addresses: their words aren't spelled, and their dots aren't sentence ends. */
const LINKS = /\b(?:https?:\/\/|www\.)\S+|\b[\w.+-]+@[\w-]+\.[\w.]+|\b[\w-]+\.(?:com|co|app|net|org|io|me|studio|photo|photography|art|shop|store|us|uk|ca|au)\b\S*/gi;

const SALESY =
  /\b(buy now|limited time( only)?|don't miss( out)?|act fast|hurry|best (deal|price) ever|click the link)\b/i;
/** Doubled on purpose often enough ("had had", "so so") to leave alone. */
const DOUBLE_OK = /^(that|had|ha|no|very|so|bye)$/i;

const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** Every whole-word spelling of `word`, each keeping its own capital, becomes `right`. */
function replaceWord(t: string, word: string, right: string): string {
  return t.replace(new RegExp(`(^|[^\\p{L}\\p{N}'’#@])(${escape(word)})(?![\\p{L}\\p{N}'’])`, "giu"), (_, lead: string, found: string) => lead + keepCap(found, right));
}

/** `right` with the first letter capitalized when `found` started with a capital. */
function keepCap(found: string, right: string): string {
  return found[0] !== found[0].toLowerCase() ? right[0].toUpperCase() + right.slice(1) : right;
}

/** Whether the word at `at` starts a sentence (or the text, or a line). */
function startsSentence(text: string, at: number): boolean {
  const before = text.slice(0, at).replace(/[^\S\n]+$/, "").replace(/["“‘'(]+$/, "");
  return before === "" || /[.!?…\n]$/.test(before);
}

/**
 * Everything worth a word in this text, in order: spelling and grammar
 * first, then style. `script` is for a reel's script (lowercase is fine
 * there); `post` is the social caption (checked against `ctx.limit`).
 */
export function checkText(text: string, options: FieldOptions = {}, ctx: CheckContext = {}): Check[] {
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
      fix: (t) => replaceWord(t, word, right),
    });
  }

  // Words the dictionary doesn't know, with a correction he's sure of.
  if (ctx.speller) {
    const links = [...text.matchAll(LINKS)].map((m) => [m.index, m.index + m[0].length]);
    const inLink = (at: number) => links.some(([a, b]) => at >= a && at < b);
    for (const match of text.matchAll(/[\p{L}\p{M}'’]+/gu)) {
      const at = match.index + (match[0].length - match[0].replace(/^['’]+/, "").length);
      const word = match[0].replace(/^['’]+|['’]+$/g, "").replace(/['’]s$/i, "");
      const lower = word.toLowerCase();
      const before = text[at - 1] ?? "";
      const after = text[match.index + match[0].length] ?? "";
      if (word.length < 3 || seen.has(lower) || Object.hasOwn(TYPOS, lower)) continue;
      // Hashtags, handles, links, file names and words glued to numbers are someone's on purpose.
      if (/[#@/_\\\p{N}]/u.test(before) || /[@/_\p{N}]/u.test(after) || inLink(at)) continue;
      // Capitalized words are names and brands (Priya, Lightroom, iPhone): his to leave alone.
      if (/\p{Lu}/u.test(word)) continue;
      if (ctx.known?.has(lower.replace(/’/g, "'")) || ctx.speller.known(word)) continue;
      const right = ctx.speller.suggest(word);
      if (!right) continue;
      seen.add(lower);
      const british = isBritishFor(word, right);
      const capital = right.toLowerCase() === lower;
      out.push({
        id: `${british ? "american" : "spell"}:${lower}`,
        kind: "typo",
        mark: word,
        word: british ? undefined : word,
        say: british ? `“${word}” is the British spelling.` : capital ? `“${word}” takes a capital.` : `Is “${word}” a typo?`,
        text: british
          ? `In American English it's “${right}”.`
          : capital
            ? `It's usually written “${right}”.`
            : `Did you mean “${right}”? If it's a word of yours, I'll remember it.`,
        button: `Change to “${right}”`,
        fix: (t) => replaceWord(t, word, right),
      });
    }
  }

  // Grammar slips with one right answer.
  for (const slip of SLIPS) {
    slip.re.lastIndex = 0;
    const m = slip.re.exec(text);
    if (!m) continue;
    const phrase = m[0];
    const right = keepCap(phrase, slip.to(...(m as unknown as [string, ...string[]])).toLowerCase());
    out.push({
      id: `grammar:${phrase.toLowerCase().replace(/\s+/g, " ").replace(/’/g, "'")}`,
      kind: "typo",
      mark: phrase,
      say: "A small grammar slip.",
      text: `“${phrase}” should be “${right}”.`,
      button: "Fix it",
      fix: (t) => t.replace(new RegExp(slip.re.source, "gi"), (found: string, ...g: unknown[]) => keepCap(found, slip.to(found, ...(g.filter((x) => typeof x === "string") as string[])).toLowerCase())),
    });
  }

  // "a apple", "an coffee": the article that goes with the sound.
  for (const m of text.matchAll(/(^|[^\p{L}\p{N}'’])(a|an|A|An)\s+([A-Za-z][a-z'’-]*)/gu)) {
    const [, , article, next] = m;
    const at = m.index + m[1].length;
    // "Plan A is…": a capital A mid-sentence is a letter, not the word.
    if (article === "A" && !startsSentence(text, at)) continue;
    const vowel = /^[aeiou]/i.test(next) ? !SOUNDS_CONSONANT.test(next) : SILENT_H.test(next);
    const want = vowel ? "an" : "a";
    if (article.toLowerCase() === want) continue;
    const pair = `${article} ${next}`;
    const right = `${keepCap(article, want)} ${next}`;
    out.push({
      id: `grammar:${pair.toLowerCase()}`,
      kind: "typo",
      mark: pair,
      say: `“${want}”, not “${article.toLowerCase()}”.`,
      text: `“${pair}” reads as “${right}”.`,
      button: "Fix it",
      fix: (t) =>
        t.replace(new RegExp(`(^|[^\\p{L}\\p{N}'’])(${article})\\s+(${escape(next)})(?![\\p{L}'’])`, "gu"), (_, lead: string, a: string, w: string) => `${lead}${keepCap(a, want)} ${w}`),
    });
    break;
  }

  // "i" on its own is "I" (script lines may be all lowercase on purpose).
  const loneI = /(^|[^\p{L}\p{N}'’.])i(?=[^\S\n]|['’](?:m|ve|ll|d)\b|[,!?]|\.(?!\p{L})|$)/u;
  if (!options.script && loneI.test(text)) {
    out.push({
      id: "grammar:i",
      kind: "typo",
      mark: undefined,
      say: "“i” on its own is “I”.",
      text: "It's always a capital, even mid-sentence.",
      button: "Fix it",
      fix: (t) => t.replace(new RegExp(loneI.source, "gu"), "$1I"),
    });
  }

  // Doubled punctuation (",," "??" ".." but not "..."), and spaces just inside brackets.
  const punct = /([,;:])\1+|\?{2,}|(?<!\.)\.\.(?!\.)|\.{4,}|\([^\S\n]+|[^\S\n]+\)/.exec(text);
  if (punct) {
    let from = punct.index;
    let to = punct.index + punct[0].length;
    while (from > 0 && /\p{L}/u.test(text[from - 1])) from--;
    while (to < text.length && /\p{L}/u.test(text[to])) to++;
    out.push({
      id: "punct",
      kind: "typo",
      mark: text.slice(from, to).trim() || undefined,
      say: "Some punctuation doubled up.",
      text: "A mark or a space in there is one too many.",
      button: "Tidy it",
      fix: (t) =>
        t
          .replace(/([,;:])\1+/g, "$1")
          .replace(/\?{2,}/g, "?")
          .replace(/\.{4,}/g, "...")
          .replace(/(?<!\.)\.\.(?!\.)/g, ".")
          .replace(/\([^\S\n]+/g, "(")
          .replace(/[^\S\n]+\)/g, ")"),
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

  // Your first words are the ones people read: don't spend them clearing your throat.
  const throat = options.script ? null : THROAT.exec(text);
  if (throat && text.length > throat[0].length + 2) {
    const opener = throat[1].replace(/[,!.]+$/, "");
    out.push({
      id: "opener",
      kind: "tone",
      mark: throat[1],
      say: "Your first words are the hook.",
      text: `Starting with “${opener}” spends them. Open on the good part.`,
      button: `Drop “${opener}”`,
      fix: (t) => {
        const m = THROAT.exec(t);
        if (!m) return t;
        const rest = t.slice(m[0].length);
        return rest[0] ? rest[0].toUpperCase() + rest.slice(1) : rest;
      },
    });
  }

  // Wordy phrases: the same thing in fewer words.
  for (const [long, short] of Object.entries(WORDY)) {
    const m = new RegExp(`\\b${escape(long).replace(/ /g, "\\s+")}\\b`, "i").exec(text);
    if (!m) continue;
    out.push({
      id: `wordy:${long}`,
      kind: "tone",
      mark: m[0],
      say: "Fewer words, same meaning.",
      text: `“${m[0]}” can just be “${short}”.`,
      button: "Tighten it",
      fix: (t) => t.replace(new RegExp(`\\b${escape(long).replace(/ /g, "\\s+")}\\b`, "gi"), (found: string) => keepCap(found, short)),
    });
  }

  // Hashtags in any script (#café, #東京).
  const tags = text.match(/#[\p{L}\p{N}_]+/gu) ?? [];
  const dupe = tags.find((tag, i) => tags.findIndex((x) => x.toLowerCase() === tag.toLowerCase()) < i);
  if (dupe) {
    out.push({
      id: "tag-twice",
      kind: "tone",
      mark: undefined,
      say: "A hashtag is in here twice.",
      text: `${dupe} shows up more than once. Once is enough.`,
      button: "Keep one of each",
      fix: (t) => {
        const had = new Set<string>();
        return t.replace(/[^\S\n]*#[\p{L}\p{N}_]+/gu, (m) => {
          const tag = m.trim().toLowerCase();
          if (had.has(tag)) return "";
          had.add(tag);
          return m;
        });
      },
    });
  }
  const spam = tags.find((tag) => SPAM_TAGS.test(tag));
  if (spam) {
    out.push({
      id: `tag-spam:${spam.toLowerCase()}`,
      kind: "tone",
      mark: spam,
      say: "That hashtag can hurt more than help.",
      text: `${spam} is a follow-for-follow tag. It tends to bring bots, not clients.`,
      button: "Take it out",
      fix: (t) => t.replace(new RegExp(`[^\\S\\n]*${escape(spam)}(?![\\p{L}\\p{N}_])`, "giu"), "").trim(),
    });
  }
  // Your own hashtag rule wins over the general "5 or fewer" (Instagram's cap).
  const rules = options.rules ? ctx.rules : undefined;
  const most = rules && rules.hashtags !== null ? rules.hashtags : MAX_HASHTAGS;
  if (tags.length > most) {
    const mine = most !== MAX_HASHTAGS;
    out.push({
      id: "hashtags",
      kind: "tone",
      say: mine ? "More hashtags than your rule." : "Lots of hashtags.",
      text: mine
        ? most === 0
          ? `${tags.length} hashtags, and your writing rules say none.`
          : `${tags.length} hashtags, and your writing rules say up to ${most}.`
        : `${tags.length} hashtags. Instagram takes 5 at most, and posts tend to do better with 5 or fewer.`,
      button: most === 0 ? "Take them out" : `Keep the first ${most}`,
      fix: (t) => {
        let n = 0;
        return t.replace(/[^\S\n]*#[\p{L}\p{N}_]+/gu, (m) => (++n > most ? "" : m)).replace(/\s+$/, "");
      },
    });
  }
  if (rules && rules.emoji !== "voice") {
    const emoji = emojiIn(text);
    const max = EMOJI_MAX[rules.emoji];
    if (emoji.length > max) {
      out.push({
        id: "emoji-rule",
        kind: "tone",
        mark: max === 0 ? emoji[0] : undefined,
        say: max === 0 ? "An emoji slipped in." : "More emoji than your rule.",
        text: max === 0 ? "Your writing rules say no emoji." : `${emoji.length} emoji, and your writing rules say up to ${max}.`,
        button: max === 0 ? "Take them out" : `Keep the first ${max}`,
        fix: (t) => {
          let n = 0;
          return t
            .replace(/[^\S\n]?(?:\p{Regional_Indicator}{2}|[#*0-9]\uFE0F?\u20E3|\p{Extended_Pictographic}(?:\uFE0F|\u200D\p{Extended_Pictographic}\uFE0F?)*)/gu, (m) => (++n > max ? "" : m))
            .replace(/[^\S\n]+$/gm, "");
        },
      });
    }
  }
  if (rules?.signOff && text.trim() && !endsWithSignOff(text, rules.signOff)) {
    const signOff = rules.signOff;
    out.push({
      id: "sign-off",
      kind: "tone",
      say: "Your sign-off is missing.",
      text: `Your posts end with “${signOff}”.`,
      button: "Add my sign-off",
      fix: (t) => addSignOff(t, signOff),
    });
  }

  // Longer than a platform you post to allows: it would be cut, or refused.
  const length = [...text.trim()].length;
  if (options.post && ctx.limit && length > ctx.limit.chars) {
    const { name, chars } = ctx.limit;
    out.push({
      id: `too-long:${name.toLowerCase()}`,
      kind: "tone",
      say: `Too long for ${name}.`,
      text: `${length.toLocaleString("en-US")} characters, and ${name} takes ${chars.toLocaleString("en-US")}. I can trim the hashtags first, then end it on the last full sentence that fits.`,
      button: "Trim to fit",
      fix: (t) => trimToFit(t, chars),
    });
  }
  return out;
}

/**
 * Fits a caption in `chars` characters: hashtags at the end go first, then
 * it ends on the last full sentence that fits, or the last whole word and "…".
 */
export function trimToFit(text: string, chars: number): string {
  const len = (s: string) => [...s].length;
  let t = text.trim();
  if (len(t) <= chars) return t;
  t = t.replace(/(?:\s*#[\p{L}\p{N}_]+)+\s*$/u, "").trim();
  if (len(t) <= chars) return t;
  const head = [...t].slice(0, chars).join("");
  const end = Math.max(...[...head.matchAll(/[.!?…](?=\s|$)/g)].map((m) => m.index + 1), 0);
  if (end > chars / 3) return head.slice(0, end).trim();
  const space = [...t].slice(0, chars - 1).join("").lastIndexOf(" ");
  return `${(space > 0 ? head.slice(0, space) : [...head].slice(0, chars - 1).join("")).replace(/[\s,;:–—-]+$/, "")}…`;
}

/**
 * Between the fields of one draft (a caption and its slides, a title and its
 * body). Each field is checked and fixed on its own, so a field's first word
 * is a sentence start and no fix can reach across into the next field.
 */
export const PART_JOIN = "\n\u2063\n";

/** Options for every field alike, or one per field (a reel's script lines start lowercase). */
export type PartOptions = FieldOptions | FieldOptions[];

/**
 * The findings in a draft made of fields joined with PART_JOIN: each field
 * checked by itself, the same finding in several fields listed once (typos
 * first), and its fix applied in every field that has it.
 */
export function checkParts(text: string, options: PartOptions = {}, ctx: CheckContext = {}): Check[] {
  const parts = text.split(PART_JOIN);
  const of = (i: number) => (Array.isArray(options) ? (options[i] ?? {}) : options);
  if (parts.length === 1) return checkText(text, of(0), ctx);
  const found = new Map<string, Check>();
  for (const [i, part] of parts.entries()) {
    for (const check of checkText(part, of(i), ctx)) {
      if (found.has(check.id)) continue;
      found.set(check.id, {
        ...check,
        fix: (t) =>
          t
            .split(PART_JOIN)
            .map((field, j) => checkText(field, of(j), ctx).find((c) => c.id === check.id)?.fix(field) ?? field)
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
  ctx: CheckContext = {},
): { text: string; fixed: Check[]; steps: { check: Check; before: string; after: string }[] } {
  const steps: { check: Check; before: string; after: string }[] = [];
  const skip = new Set<string>();
  // Every text seen so far: two fixes undoing each other would go round forever.
  const seen = new Set<string>([text]);
  let out = text;
  for (;;) {
    const next = checkParts(out, options, ctx).find((c) => keep(c) && !skip.has(c.id));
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
  typo: "Common typos",
  spell: "Spelling (dictionary)",
  american: "American spelling",
  grammar: "Grammar slips",
  punct: "Doubled punctuation",
  opener: "Openings that clear their throat",
  wordy: "Wordy phrases",
  "tag-twice": "Repeated hashtags",
  "tag-spam": "Follow-for-follow hashtags",
  "too-long": "Too long for a platform",
  twice: "Doubled words",
  spaces: "Stray spaces",
  lowercase: "Capital letters at the start of sentences",
  "missing-space": "Missing spaces",
  exclamations: "Too many exclamation marks",
  salesy: "Salesy phrases",
  hashtags: "Too many hashtags",
  "emoji-rule": "Emoji beyond your writing rules",
  "sign-off": "Missing sign-off",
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
