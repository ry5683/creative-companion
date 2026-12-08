/**
 * The voices the companion can speak in (Settings > Accessibility, and the
 * setup's accessibility step). Shared by the server and the browser, so it
 * holds no browser or server code.
 *
 * Each voice has two sides:
 * - an ElevenLabs stock voice, used where spoken replies are set up (the
 *   hosted app). The browser only ever sends the voice's name ("him-deep"),
 *   never an ElevenLabs id, so nobody can make the server speak in a voice
 *   that isn't on this list.
 * - what to look for among the browser's own built-in voices, for when
 *   ElevenLabs isn't set up or fails. Browsers don't say whether a voice is
 *   male or female, so we look for well-known voice names on each platform
 *   (Apple, Windows, Chrome, Android) and fall back to a lower or higher
 *   pitch when none of them is there.
 *
 * All of the ElevenLabs voices are from its "default voices" list, which
 * every account can use: https://elevenlabs.io/docs/voices/default-voices
 */

export type CompanionVoice = "her-warm" | "her-bright" | "her-british" | "him-warm" | "him-deep" | "him-british";

export interface VoiceInfo {
  who: "her" | "him";
  /** What the settings call it. */
  label: string;
  /** ElevenLabs voice id. */
  elevenLabs: string;
  /** Built-in browser voices to try, best first. A voice matches when its name contains one of these. */
  browserNames: string[];
  /** British voices look for an en-GB browser voice first. */
  british: boolean;
}

/** Well-known female voices on Apple, Windows, Chrome and Android, best first. */
const HER = ["Ava", "Samantha", "Allison", "Susan", "Zoe", "Jenny", "Aria", "Emma", "Michelle", "Zira", "Google US English", "Female"];
const HER_UK = ["Serena", "Kate", "Stephanie", "Libby", "Sonia", "Maisie", "Hazel", "Google UK English Female", "Female"];
/** Well-known male voices, best first. */
const HIM = ["Evan", "Nathan", "Tom", "Aaron", "Alex", "Andrew", "Guy", "Brian", "Christopher", "Eric", "Davis", "David", "Mark", "Male"];
const HIM_UK = ["Daniel", "Oliver", "Arthur", "Ryan", "Thomas", "Google UK English Male", "George", "Male"];

export const VOICES: Record<CompanionVoice, VoiceInfo> = {
  // The voice he has always had, so nothing changes for anyone who never picks one.
  "her-warm": { who: "her", label: "Warm", elevenLabs: "21m00Tcm4TlvDq8ikWAM", browserNames: HER, british: false },
  "her-bright": { who: "her", label: "Bright", elevenLabs: "cgSgspJ2msm6clMCkdW9", browserNames: ["Allison", "Zoe", "Ava", ...HER], british: false },
  "her-british": { who: "her", label: "British", elevenLabs: "pFZP5JQG7iQjIQuC4Bku", browserNames: HER_UK, british: true },
  "him-warm": { who: "him", label: "Warm", elevenLabs: "cjVigY5qzO86Huf0OWal", browserNames: HIM, british: false },
  "him-deep": { who: "him", label: "Deep", elevenLabs: "nPczCjzI2devNBz1zQrb", browserNames: ["Aaron", "Tom", "Guy", "David", ...HIM], british: false },
  "him-british": { who: "him", label: "British", elevenLabs: "JBFqnCBsd6RMkjVDRZzb", browserNames: HIM_UK, british: true },
};

export const DEFAULT_VOICE: CompanionVoice = "her-warm";

export function isVoice(value: unknown): value is CompanionVoice {
  return typeof value === "string" && Object.prototype.hasOwnProperty.call(VOICES, value);
}

/** The voices of one kind, in the order the settings show them. */
export function voicesOf(who: "her" | "him"): CompanionVoice[] {
  return (Object.keys(VOICES) as CompanionVoice[]).filter((k) => VOICES[k].who === who);
}

/**
 * Switching between female and male keeps the same spot in the row (warm
 * stays warm, British stays British), so the change is only the one asked for.
 */
export function switchWho(voice: CompanionVoice, who: "her" | "him"): CompanionVoice {
  if (VOICES[voice].who === who) return voice;
  const at = voicesOf(VOICES[voice].who).indexOf(voice);
  return voicesOf(who)[at] ?? voicesOf(who)[0];
}

/** A short line for the "Hear it" button. */
export function sampleLine(voice: CompanionVoice, name: string): string {
  const who = name.trim() || "your companion";
  return VOICES[voice].who === "her"
    ? `Hi, I'm ${who}. This is how I'll sound when I talk to you.`
    : `Hey, I'm ${who}. This is how I'll sound when I talk to you.`;
}

/** The minimal shape of a browser voice, so this can be tested without a browser. */
export interface BrowserVoice {
  name: string;
  lang: string;
}

/**
 * The best built-in browser voice for a choice, and whether it really is
 * the right kind. When it isn't (the browser has no male voice, say), the
 * caller shifts the pitch so the choice still makes a difference.
 */
export function pickBrowserVoice<V extends BrowserVoice>(voices: V[], choice: CompanionVoice): { voice: V | null; matched: boolean } {
  const info = VOICES[choice];
  const english = voices.filter((v) => v.lang.toLowerCase().startsWith("en"));
  const british = english.filter((v) => /en[-_]gb/i.test(v.lang));
  const pools = info.british ? [british, english] : [english.filter((v) => /en[-_]us/i.test(v.lang)), english];
  const other = info.who === "her" ? [...HIM, ...HIM_UK] : [...HER, ...HER_UK];
  for (const pool of pools) {
    for (const name of info.browserNames) {
      const hit = pool.find((v) => named(v, name));
      if (hit) return { voice: hit, matched: true };
    }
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

/** The pitch to use with a browser voice: lower or higher when no voice of the right kind was found. */
export function browserPitch(choice: CompanionVoice, matched: boolean): number {
  if (matched) return 1;
  return VOICES[choice].who === "him" ? 0.75 : 1.15;
}
