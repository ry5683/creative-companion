import nspell from "nspell";

/**
 * The companion's spell checker: a real American English dictionary
 * (Hunspell en_US from SCOWL, in public/dictionaries), run in the browser,
 * so nothing you write leaves the page to be checked.
 *
 * It is careful rather than eager. A word only counts as misspelled when
 * the dictionary doesn't know it, it isn't a regular way of making a word
 * the dictionary knows (influencer, reshoot, vibey), it isn't two known
 * words run together (goldenhour), it isn't one of the words photographers
 * and creators use every day (bokeh, headshots, matcha), and there's a
 * close, confident correction. Names and brands (anything capitalized),
 * hashtags, handles and links are left to checks.ts, which skips them, and
 * so are your own words (lib/companion/words.ts).
 */

export interface Speller {
  /** True when the word is spelled right (any capitalization the dictionary allows). */
  known(word: string): boolean;
  /** The one correction he's confident about, or null to leave it alone. */
  suggest(word: string): string | null;
}

/**
 * Everyday words for photographers and creators that the dictionary
 * doesn't have. Lowercase; checked case-insensitively.
 */
const EXTRA = new Set(
  `bokeh headshot headshots photoshoot photoshoots ok okay café cafés cafe instagrammable influencer influencers
  livestream livestreams livestreamed livestreaming vlog vlogs vlogger vloggers vlogging moodboard moodboards flatlay flatlays
  timelapse timelapses hyperlapse hyperlapses jpeg jpegs mirrorless dslr dslrs gimbal gimbals softbox softboxes backlit backlighting
  lowlight lookbook lookbooks cakesmash brandshoot microwedding microweddings photobooth photobooths photog photogs collab collabs
  collabed bts matcha cortado cortados macchiato macchiatos pourover charcuterie boho vibey candids unposed colorgrade colorgraded
  colorgrading reshoot reshoots reshot staycation staycations roadtrip roadtrips goldenhour fam besties bestie lol omg tbt fyi
  dm dms dmed dming linkinbio swipeable tiktok tiktoks youtube youtuber youtubers etsy shopify lightroom photoshop capcut
  instagram facebook bluesky linkedin pinterest substack ig insta reels carousel carousels hashtag hashtags selfie selfies
  newborn newborns elopement elopements eloped boudoir maternity editorial editorials retouch retouched retoucher retouching
  presets preset unedited behind-the-scenes golden-hour blue-hour flat-lay pour-over cake-smash f-stop f-stops iso
  prime primes speedlight speedlights strobe strobes cinematic cinematography cinematographer sooc rawfile raws dng heic
  airbnb uber gonna wanna gotta kinda sorta y'all ya yep yup nope ugh hmm wow yay aww awww oof
  barista baristas latte lattes espresso espressos croissant croissants brunch foodie foodies sourdough
  homestudio skintone skintones colorway colorways sneakerhead streetwear athleisure`
    .split(/\s+/)
    .filter(Boolean),
);

/** Endings that make a new word from one the dictionary knows. */
const SUFFIXES = ["'s", "s", "es", "er", "ers", "ing", "ed", "y", "ly", "able", "ish", "ness", "less", "ful", "ies"];
const PREFIXES = ["re", "un", "pre", "over", "under", "micro", "mini", "mega", "self", "non", "photo", "post", "mid", "out"];

/** British spelling patterns and their American form. */
const BRITISH: [RegExp, string][] = [
  [/our/g, "or"],
  [/is(e|ed|es|ing|ation|ations)\b/g, "iz$1"],
  [/ys(e|ed|es|ing)\b/g, "yz$1"],
  [/tre(s?)\b/g, "ter$1"],
  [/ogue(s?)\b/g, "og$1"],
  [/ence\b/g, "ense"],
  [/ll(ed|ing|er|ers)\b/g, "l$1"],
  [/ae/g, "e"],
  [/grey/g, "gray"],
];

/** Damerau-Levenshtein distance (with adjacent swaps), for short words. */
export function distance(a: string, b: string): number {
  const d: number[][] = Array.from({ length: a.length + 1 }, (_, i) => [i, ...Array(b.length).fill(0)]);
  for (let j = 1; j <= b.length; j++) d[0][j] = j;
  for (let i = 1; i <= a.length; i++) {
    for (let j = 1; j <= b.length; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + cost);
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) d[i][j] = Math.min(d[i][j], d[i - 2][j - 2] + 1);
    }
  }
  return d[a.length][b.length];
}

/** Neighbors on a QWERTY keyboard, for slips of the finger. */
const ROWS = ["qwertyuiop", "asdfghjkl", "zxcvbnm"];
function nextTo(x: string, y: string): boolean {
  const at = (c: string) => ROWS.findIndex((r) => r.includes(c));
  const [rx, ry] = [at(x), at(y)];
  if (rx < 0 || ry < 0) return false;
  const [cx, cy] = [ROWS[rx].indexOf(x), ROWS[ry].indexOf(y)];
  return Math.abs(rx - ry) <= 1 && Math.abs(cx - cy) <= 1;
}

/**
 * Close enough to be the word you meant, the way real typos happen: a
 * letter left out or doubled, two letters swapped, a neighboring key, a
 * vowel mixed up in a long word. Not just a word that looks a bit like it:
 * "barong" (a Filipino shirt) is not a slip for "baring", and "dhol" (a
 * drum) is not "dhow".
 */
export function confident(word: string, fix: string): boolean {
  const a = word.toLowerCase();
  const b = fix.toLowerCase();
  if (a === b) return true; // only the capital is wrong ("monday")
  if (/[\s-]/.test(fix) || a.length < 5) return false;
  const d = distance(a, b);
  if (d === 2) return a.length >= 8 && Math.abs(a.length - b.length) === 2; // two letters left out ("photgrapy")
  if (d !== 1) return false;
  // One letter too many at the end is usually a different word ("repo", "const"), not a slip.
  if (a.length === b.length + 1 && a.startsWith(b) && a.at(-1) !== a.at(-2)) return false;
  if (a.length !== b.length) return true; // a letter left out or one too many
  const diff = [...a].map((c, i) => (c === b[i] ? -1 : i)).filter((i) => i >= 0);
  if (diff.length === 2) return true; // two letters swapped
  const [x, y] = [a[diff[0]], b[diff[0]]];
  const vowels = /[aeiouy]/;
  return (vowels.test(x) && vowels.test(y) && a.length >= 7) || (nextTo(x, y) && a.length >= 7);
}

/** Builds one from a Hunspell .aff and .dic (text or bytes). */
export function makeSpeller(aff: string | Uint8Array, dic: string | Uint8Array): Speller {
  const toText = (x: string | Uint8Array) => (typeof x === "string" ? x : new TextDecoder().decode(x));
  const dict = nspell(toText(aff), toText(dic));
  const knownCache = new Map<string, boolean>();
  const suggestCache = new Map<string, string | null>();

  const inDict = (w: string) => w.length > 0 && (EXTRA.has(w.toLowerCase()) || dict.correct(w) || dict.correct(w.toLowerCase()));

  /** A regular way of making a known word: influencer, reshoot, vibey, photoshoot. */
  const derived = (w: string) => {
    const lower = w.toLowerCase();
    for (const s of SUFFIXES) {
      if (!lower.endsWith(s) || lower.length - s.length < 3) continue;
      const stem = lower.slice(0, -s.length);
      // "realy", "finaly": an -ally word missing a letter, not real + y.
      if (s === "y" && stem.endsWith("l")) continue;
      // "happyness": a y turns to i before these ("happiness").
      if (/^(ness|less|ful|ly)$/.test(s) && /[^aeiou]y$/.test(stem)) continue;
      // influenc+er → influence; shopp+ing → shop; happi+ly → happy
      // "weding", "shoping": a short word ending consonant-vowel-consonant doubles its last letter first.
      const mustDouble = /^[aeiy]/.test(s) && stem.length <= 4 && /[^aeiou][aeiou][^aeiouwxy]$/.test(stem);
      const stems = [stem, `${stem}e`, stem.replace(/(.)\1$/, "$1"), stem.replace(/i$/, "y")].filter((x) => !(mustDouble && x === stem));
      if (stems.some((x) => x.length >= 3 && inDict(x))) return true;
    }
    for (const p of PREFIXES) {
      const rest = lower.startsWith(p) ? lower.slice(p.length).replace(/^-/, "") : "";
      if (rest.length >= 4 && (inDict(rest) || EXTRA.has(rest))) return true;
    }
    return false;
  };

  /** Two known words run together: goldenhour, sunsetlover. Each part at least 4 letters ("sup" + "rise" isn't one). */
  const compound = (w: string) => {
    const lower = w.toLowerCase();
    for (let i = 4; i <= lower.length - 4; i++) {
      if (inDict(lower.slice(0, i)) && inDict(lower.slice(i))) return true;
    }
    return false;
  };

  /** The American spelling the dictionary has for a British one, if any. */
  const britishOf = (w: string): string | null => {
    const lower = w.toLowerCase();
    for (const [from, to] of BRITISH) {
      const swapped = lower.replace(from, to);
      if (swapped !== lower && dict.correct(swapped)) return swapped;
    }
    return null;
  };

  const known = (raw: string) => {
    const w = raw.replace(/[’‘]/g, "'");
    const hit = knownCache.get(w);
    if (hit !== undefined) return hit;
    // A British spelling isn't a made-up word: "colour" is not "co" + "lour".
    // "thankfull", "wonderfull": one l too many, not thank + full.
    const extraL = /ll$/i.test(w) && inDict(w.slice(0, -1));
    const ok = inDict(w) || (!extraL && (!britishOf(w) && (w.split("-").every((part) => part.length > 0 && (inDict(part) || derived(part))) || derived(w) || compound(w))));
    knownCache.set(w, ok);
    return ok;
  };

  return {
    known,
    suggest(raw) {
      const w = raw.replace(/[’‘]/g, "'");
      if (suggestCache.has(w)) return suggestCache.get(w)!;
      const american = britishOf(w);
      const fix = american || (dict.suggest(w).find((s) => confident(w, s)) ?? null);
      suggestCache.set(w, fix);
      return fix;
    },
  };
}

let loading: Promise<Speller | null> | null = null;
let ready: Speller | null = null;

/** The speller, once it has loaded in this browser (null until then). */
export function currentSpeller(): Speller | null {
  return ready;
}

/**
 * Loads the dictionary once per visit (about 200 KB over the wire). Null
 * when it can't load: the companion still catches the common typos.
 */
export function loadSpeller(): Promise<Speller | null> {
  loading ??= Promise.all(["/dictionaries/en-US.aff", "/dictionaries/en-US.dic"].map((url) => fetch(url).then((r) => (r.ok ? r.text() : Promise.reject(new Error(url))))))
    .then(([aff, dic]) => (ready = makeSpeller(aff, dic)))
    .catch(() => {
      // Try again on the next page that asks.
      loading = null;
      return null;
    });
  return loading;
}

/** For tests: use this speller as if it had loaded. */
export function setSpeller(speller: Speller | null): void {
  ready = speller;
}

/**
 * British spellings with an American one: “colour” is “color”. The
 * dictionary is American, so it suggests the American form; this says why.
 */
export function isBritishFor(word: string, american: string): boolean {
  const b = word.toLowerCase();
  const a = american.toLowerCase();
  return BRITISH.some(([from, to]) => {
    const swapped = b.replace(from, to);
    return swapped !== b && swapped === a;
  });
}
