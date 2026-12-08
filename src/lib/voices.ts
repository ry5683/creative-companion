/**
 * The voices the companion can speak in (Settings > Companion, and the
 * setup's "Now me" step). Shared by the server and the browser, so it
 * holds no browser or server code.
 *
 * Three groups: 10 female, 10 male, and 8 playful ones: chibi little robot
 * helpers, for people who'd like him to sound small and cute.
 *
 * Each voice has two sides:
 * - an ElevenLabs voice, used where spoken replies are set up (the hosted
 *   app). The browser only ever sends the voice's name ("him-deep"), never
 *   an ElevenLabs id, so nobody can make the server speak in a voice that
 *   isn't on this list.
 * - what to look for among the browser's own built-in voices, for when
 *   ElevenLabs isn't set up or fails. Browsers don't say whether a voice is
 *   male or female, so we look for well-known voice names on each platform
 *   (Apple, Windows, Chrome, Android) and fall back to a lower or higher
 *   pitch when none of them is there.
 *
 * Every ElevenLabs voice here is one of its "Infinity" voices: made by
 * ElevenLabs from licensed recordings and kept in its Voice Library for
 * good (the old default voices stop working on December 31, 2026). See
 * https://elevenlabs.io/docs/help-center/product/voices/my-voices/what-are-default-voices
 * Library voices need a paid ElevenLabs plan to use through the API; on the
 * free plan the browser's voice is used instead. Any one voice can be
 * swapped without a code change: ELEVENLABS_VOICE_HER_BRIGHT=<voice id>,
 * and so on (lib/speech.ts).
 *
 * The playful voices are bright, friendly voices played smaller and quicker
 * (`tone`, 1 plays a voice as it is) with a little robot shimmer (`robot`).
 * For voices that are entirely our own, make them with ElevenLabs Voice
 * Design and set ELEVENLABS_VOICE_FUN_PIXEL and so on.
 */

export type VoiceGroup = "her" | "him" | "fun";

export interface VoiceInfo {
  group: VoiceGroup;
  /** Which kind of browser voice to fall back on. Always "her" or "him", playful voices included. */
  sounds: "her" | "him";
  /** What the settings call it. */
  label: string;
  /** A few words on how it sounds, shown under the name. */
  note: string;
  /** ElevenLabs voice id. */
  elevenLabs: string;
  /** Built-in browser voices to try, best first. A voice matches when its name contains one of these. */
  browserNames: string[];
  /** Which English the browser voice should speak: an en-GB or en-AU voice is looked for first. */
  accent: "us" | "gb" | "au";
  /** Higher and faster (above 1) or lower and slower (below 1). 1 for most voices. */
  tone: number;
  /** How much of a robot it sounds, 0 (none) to 1: a metallic shimmer added as it plays (lib/talk.ts). */
  robot: number;
}

/** Well-known female voices on Apple, Windows, Chrome and Android, best first. */
const HER = ["Ava", "Samantha", "Allison", "Susan", "Zoe", "Jenny", "Aria", "Emma", "Michelle", "Zira", "Google US English", "Female"];
const HER_UK = ["Serena", "Kate", "Stephanie", "Libby", "Sonia", "Maisie", "Hazel", "Google UK English Female", "Female"];
const HER_AU = ["Karen", "Natasha", "Catherine", ...HER];
/** Well-known male voices, best first. */
const HIM = ["Evan", "Nathan", "Tom", "Aaron", "Alex", "Andrew", "Guy", "Brian", "Christopher", "Eric", "Davis", "David", "Mark", "Male"];
const HIM_UK = ["Daniel", "Oliver", "Arthur", "Ryan", "Thomas", "Google UK English Male", "George", "Male"];
const HIM_AU = ["Lee", "William", "Gordon", ...HIM];
const HIM_DEEP = ["Aaron", "Tom", "Guy", "David", ...HIM];

/** A shorthand for the table below. */
function v(group: VoiceGroup, label: string, note: string, elevenLabs: string, browserNames: string[], more: Partial<VoiceInfo> = {}): VoiceInfo {
  const sounds = group === "fun" ? (more.sounds ?? "her") : group;
  return { group, sounds, label, note, elevenLabs, browserNames, accent: "us", tone: 1, robot: 0, ...more };
}

/**
 * Every voice, in the order the settings show them. The first three of
 * each kind are the ones there have always been, so a saved choice keeps
 * its name; add new voices at the end of their group.
 */
export const VOICES = {
  // The voice he has always had (Janet is what ElevenLabs moved the old one, Rachel, to).
  "her-warm": v("her", "Warm", "Calm and reassuring", "eLDc7xhWxG2FElT3kUTj", HER),
  "her-bright": v("her", "Bright", "Upbeat and natural", "g7LVvkPWALzPxOQbF6OE", HER),
  "her-british": v("her", "British", "Storyteller", "22N9cF8z0o7y23njdyaY", HER_UK, { accent: "gb" }),
  "her-soft": v("her", "Soft", "Gentle and warm", "OZ0L6eISlOejga3XjDFt", HER),
  "her-friendly": v("her", "Friendly", "Casual, like a neighbor", "QtY3JBOUKEB5xzrRfOKc", HER),
  "her-crisp": v("her", "Crisp", "Clear narrator", "WQP7cQUF5aAS6Axh5yaa", HER),
  "her-lively": v("her", "Lively", "Modern and upbeat", "dvbL7qkNGZY1IqPGZAjM", HER),
  "her-polished": v("her", "Polished", "Newsreader", "BFd5oBc2DDna33pSi4Gf", HER),
  "her-elegant": v("her", "Elegant", "Refined British", "KKqCgJEpQqvlGXepFfmn", HER_UK, { accent: "gb" }),
  "her-aussie": v("her", "Australian", "Relaxed and kind", "L4bD71zGAYHMT7a6MLwc", HER_AU, { accent: "au" }),

  "him-warm": v("him", "Warm", "Grounded storyteller", "gOupLcAkjEnguROwi4oS", HIM),
  "him-deep": v("him", "Deep", "Late-night storyteller", "8dEUmyPMdDdK91vboYih", HIM_DEEP),
  "him-british": v("him", "British", "Crisp baritone", "6WwXjDDEMyNmFG95zycZ", HIM_UK, { accent: "gb" }),
  "him-friendly": v("him", "Friendly", "Natural and helpful", "l7kNoIfnJKPg7779LI2t", HIM),
  "him-steady": v("him", "Steady", "Trusted guide", "AaOhDHYJ1XLZk74lXhdE", HIM),
  "him-bright": v("him", "Bright", "Clear and upbeat", "ktkP7Nsj67dw2zcplQYt", HIM),
  "him-cool": v("him", "Cool", "Effortless and easy", "7QN34D2r3hCNwbOYIeK0", HIM),
  "him-anchor": v("him", "Anchor", "Articulate newsreader", "fnYMz3F5gMEDGMWcH1ex", HIM),
  "him-seasoned": v("him", "Seasoned", "Older, a mentor", "FrS6cKLB1wg4WYgPa9GW", HIM_DEEP),
  "him-aussie": v("him", "Australian", "Dry and calm", "jSuBIjxMKhqIfb0wCK1F", HIM_AU, { accent: "au" }),

  // Little robot helpers: bright, friendly voices played smaller and quicker, with a touch of robot (`robot`).
  "fun-pixel": v("fun", "Pixel", "Bright and bubbly", "dvbL7qkNGZY1IqPGZAjM", HER, { tone: 1.3, robot: 0.25 }),
  "fun-button": v("fun", "Button", "Tiny and sweet", "QtY3JBOUKEB5xzrRfOKc", HER, { tone: 1.36, robot: 0.15 }),
  "fun-bolt": v("fun", "Bolt", "Zippy and quick", "g7LVvkPWALzPxOQbF6OE", HER, { tone: 1.3, robot: 0.4 }),
  "fun-chip": v("fun", "Chip", "Cheerful sidekick", "l7kNoIfnJKPg7779LI2t", HIM, { sounds: "him", tone: 1.3, robot: 0.3 }),
  "fun-gizmo": v("fun", "Gizmo", "Busy little helper", "ktkP7Nsj67dw2zcplQYt", HIM, { sounds: "him", tone: 1.32, robot: 0.5 }),
  "fun-sprocket": v("fun", "Sprocket", "Brave tin buddy", "10NkTYmU7tSz3Kkl3Lex", HIM, { sounds: "him", tone: 1.26, robot: 0.55 }),
  "fun-nibble": v("fun", "Nibble", "Soft and sleepy", "OZ0L6eISlOejga3XjDFt", HER, { tone: 1.28, robot: 0.12 }),
  "fun-widget": v("fun", "Widget", "Classic beep-boop", "7QN34D2r3hCNwbOYIeK0", HIM, { sounds: "him", tone: 1.24, robot: 0.75 }),
} satisfies Record<string, VoiceInfo>;

export type CompanionVoice = keyof typeof VOICES;

/** The groups, in the order the settings show them, and what they're called there. */
export const VOICE_GROUPS: [VoiceGroup, string][] = [
  ["her", "Female"],
  ["him", "Male"],
  ["fun", "Playful"],
];

export const DEFAULT_VOICE: CompanionVoice = "her-warm";

export function isVoice(value: unknown): value is CompanionVoice {
  return typeof value === "string" && Object.prototype.hasOwnProperty.call(VOICES, value);
}

/** The voices of one group, in the order the settings show them. */
export function voicesOf(group: VoiceGroup): CompanionVoice[] {
  return (Object.keys(VOICES) as CompanionVoice[]).filter((k) => VOICES[k].group === group);
}

/**
 * Switching groups keeps the same spot in the row where it can (warm stays
 * warm, British stays British), so the change is only the one asked for.
 */
export function switchGroup(voice: CompanionVoice, group: VoiceGroup): CompanionVoice {
  if (VOICES[voice].group === group) return voice;
  const at = voicesOf(VOICES[voice].group).indexOf(voice);
  return voicesOf(group)[at] ?? voicesOf(group)[0];
}

/**
 * When the companion becomes "he" or "she" (Settings > Companion, setup),
 * the voice follows to a male or female one in the same spot, unless a
 * playful voice is picked. "They" keeps whatever voice there is. Any voice
 * can still be picked afterwards: it's a suggestion, not a lock.
 */
export function voiceForPronoun(voice: CompanionVoice, pronoun: "he" | "she" | "they"): CompanionVoice {
  if (pronoun === "they" || VOICES[voice].group === "fun") return voice;
  return switchGroup(voice, pronoun === "she" ? "her" : "him");
}

/**
 * What each voice says when you try it. The same for everyone (no name in
 * it), so the server can make each sample once and keep it
 * (/api/speak/sample), and a tap plays it straight away.
 */
export function sampleLine(voice: CompanionVoice): string {
  const info: VoiceInfo = VOICES[voice];
  if (info.group === "fun") return "Beep boop! Hi there! I'm your little helper. Let's make something great!";
  return "Hi! This is how I'll sound when I talk to you. Let's make something great.";
}

/** Each voice's own color, for its wave while it plays. Neighbors never share one. */
const COLORS = ["#f28c38", "#17a398", "#7c6cf0", "#e4577a", "#3d8bf2", "#d9a514", "#3fae5a", "#c45bd6", "#e0663b", "#2fb3c9"];
export function voiceColor(voice: CompanionVoice): string {
  const offset = { her: 0, him: 3, fun: 6 }[VOICES[voice].group];
  return COLORS[(placeOf(voice) + offset) % COLORS.length];
}

/** The minimal shape of a browser voice, so this can be tested without a browser. */
export interface BrowserVoice {
  name: string;
  lang: string;
}

/** Where a voice sits in its group: 0 for the first. */
function placeOf(choice: CompanionVoice): number {
  return voicesOf(VOICES[choice].group).indexOf(choice);
}

/**
 * The best built-in browser voice for a choice, and whether it really is
 * the right kind. When it isn't (the browser has no male voice, say), the
 * caller shifts the pitch so the choice still makes a difference.
 *
 * A device has only a few voices of each kind, so ten choices share them:
 * each choice takes a different one of the fitting voices in turn (by its
 * place in the group), and browserPitch nudges each a little, so every
 * card sounds different from the one next to it even without ElevenLabs.
 */
export function pickBrowserVoice<V extends BrowserVoice>(voices: V[], choice: CompanionVoice): { voice: V | null; matched: boolean } {
  const info: VoiceInfo = VOICES[choice];
  const english = voices.filter((v) => v.lang.toLowerCase().startsWith("en"));
  const accent = new RegExp(`^en[-_]${info.accent}`, "i");
  const pools = [english.filter((v) => accent.test(v.lang)), english];
  const other = info.sounds === "her" ? [...HIM, ...HIM_UK, ...HIM_AU] : [...HER, ...HER_UK, ...HER_AU];
  for (const pool of pools) {
    const fits: V[] = [];
    for (const name of info.browserNames) {
      for (const hit of pool.filter((v) => named(v, name))) if (!fits.includes(hit)) fits.push(hit);
    }
    if (fits.length) return { voice: fits[placeOf(choice) % fits.length], matched: true };
  }
  // Nothing known: any English voice that isn't a known voice of the other kind.
  const unknown = english.find((v) => !other.some((n) => named(v, n)));
  return { voice: unknown ?? english[0] ?? null, matched: false };
}

/** Whether a voice's name has this word in it, as a whole word ("Male" is inside "Female", "Ava" inside "Java"). */
function named(voice: BrowserVoice, word: string): boolean {
  const escaped = word.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return new RegExp(`(^|[^a-z])${escaped}([^a-z]|$)`, "i").test(voice.name);
}

/** Pitch nudges for the first, second, third... voice of a group. The first stays as it is. */
const NUDGES = [0, 0.08, -0.08, 0.16, -0.14, 0.04, -0.04, 0.12, -0.11, 0.2];

/**
 * The pitch to use with a browser voice (browsers take 0 to 2, 1 as usual):
 * lower or higher when no voice of the right kind was found, and pushed
 * further for the playful voices.
 */
export function browserPitch(choice: CompanionVoice, matched: boolean): number {
  const info: VoiceInfo = VOICES[choice];
  const base = matched ? 1 : info.sounds === "him" ? 0.75 : 1.15;
  // Browser pitch changes sound much milder than playing audio faster, so the tone counts for more here.
  // A small nudge by place in the group, so voices that share a browser voice still differ.
  const nudge = NUDGES[placeOf(choice) % NUDGES.length];
  const pitch = base * (1 + (info.tone - 1) * 2.5) + nudge;
  return Math.round(Math.min(2, Math.max(0.1, pitch)) * 100) / 100;
}

/** How fast the browser voice speaks: a touch quicker than usual, and quicker or slower for playful voices. */
export function browserRate(choice: CompanionVoice): number {
  return Math.round(1.04 * Math.sqrt(VOICES[choice].tone) * 100) / 100;
}
