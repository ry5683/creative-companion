import { prefsTouched } from "./prefsSync";
import { DEFAULT_VOICE, isVoice, type CompanionVoice } from "./voices";

/**
 * Accessibility settings (Settings > Accessibility, and the setup):
 *
 * - textSize: how big every bit of text is, as a share of the usual size
 *   (0.85 to 1.5). It sets --ts on <html>; every font size in the app is
 *   written as "N px times --ts" (the fs-N classes and the font sizes in
 *   globals.css), so all text grows together and nothing else moves.
 * - readAloud: he says everything he tells you out loud: his speech
 *   bubbles, his tips and the tour. (Answer out loud, in lib/talkBack, is
 *   only for replies when you talk to him.)
 * - voice: which voice he speaks in, for both of those: female, male or a
 *   playful little robot helper. The list is in lib/voices.ts.
 * - motion: "less" calms the whole app whatever the device says: no page
 *   slides, no flights, no loops. "auto" follows the device's own setting.
 * - bubbles: how long his bubbles stay up: normal, twice as long, or three
 *   times as long, for people who read slowly.
 * - contrast: "more" darkens gray text and edges and takes away see-through
 *   glass and film grain. "auto" still does that when the device asks for
 *   more contrast (globals.css follows prefers-contrast).
 * - colors: "safe" swaps the green/orange/red status colors for blue and
 *   orange, which people with any kind of color blindness can tell apart.
 * - font: "easy" sets all text in Atkinson Hyperlegible, a font made to keep
 *   look-alike letters (I l 1, O 0, b d) apart, for low vision and dyslexia.
 * - spacing: "roomy" spreads letters, words and lines out a little.
 * - targets: "big" makes every button, tab and field at least 52px each way
 *   (icons inside grow to match),
 *   for shaky hands, big fingers or a hard-to-aim pointer.
 * - focus: "bold" draws a thick, high-contrast ring around whatever the
 *   keyboard is on, so it's easy to follow.
 * - videos: "tap" keeps videos and the TikTok preview still until you press play.
 * - stretch: how much he and your tab stretch into the app's parts (the
 *   Tour look). "full": tips, the text box, the listening bar, his work
 *   bar and toasts all stretch out of them. "lighter": only tips and the
 *   text box stretch; the rest fade in. "still": nothing stretches, every
 *   box fades in. Less motion is "still" whatever this says.
 * - keys: false turns off the one-letter review shortcuts (A, C, S, P, X),
 *   which speech input and stray key presses can set off by accident.
 *
 * Kept in this browser (localStorage cc-access) and in your account, so
 * every device you sign in on has them. The theme script (lib/theme.ts)
 * puts --ts and data-motion on <html> before the page paints, so text never
 * jumps size as the page loads.
 */

export interface Access {
  textSize: number;
  readAloud: boolean;
  voice: CompanionVoice;
  motion: "auto" | "less";
  bubbles: "normal" | "longer" | "longest";
  contrast: "auto" | "more";
  colors: "usual" | "safe";
  font: "usual" | "easy";
  spacing: "usual" | "roomy";
  targets: "usual" | "big";
  focus: "usual" | "bold";
  videos: "auto" | "tap";
  stretch: "full" | "lighter" | "still";
  keys: boolean;
}

export const ACCESS_KEY = "cc-access";
/** Fired on window when any of them change (detail: the new settings). */
export const ACCESS_EVENT = "cc-access";

export const TEXT_MIN = 0.85;
export const TEXT_MAX = 1.5;
export const DEFAULT_ACCESS: Access = {
  textSize: 1,
  readAloud: false,
  voice: DEFAULT_VOICE,
  motion: "auto",
  bubbles: "normal",
  contrast: "auto",
  colors: "usual",
  font: "usual",
  spacing: "usual",
  targets: "usual",
  focus: "usual",
  videos: "auto",
  stretch: "full",
  keys: true,
};

/**
 * The settings that change how the page is drawn, each as an attribute on
 * <html> (data-contrast="more", data-font="easy", ...) that globals.css
 * styles. Each is on only for the value given here.
 */
export const PAINTED = {
  contrast: "more",
  colors: "safe",
  font: "easy",
  spacing: "roomy",
  targets: "big",
  focus: "bold",
} as const satisfies Partial<Record<keyof Access, string>>;

/** How much longer his bubbles stay up. */
export const BUBBLE_SCALE: Record<Access["bubbles"], number> = { normal: 1, longer: 2, longest: 3 };

/** Cleans what was stored (in this browser or the account) into settings that are safe to use. */
export function cleanAccess(raw: unknown): Access {
  const r = raw && typeof raw === "object" ? (raw as Record<string, unknown>) : {};
  const size = typeof r.textSize === "number" && Number.isFinite(r.textSize) ? r.textSize : 1;
  return {
    textSize: Math.round(Math.min(TEXT_MAX, Math.max(TEXT_MIN, size)) * 100) / 100,
    readAloud: r.readAloud === true,
    // The old playful voices (Dec 8) became the little robot helpers: keep "playful" for whoever picked one.
    voice: isVoice(r.voice) ? r.voice : typeof r.voice === "string" && r.voice.startsWith("fun-") ? "fun-pixel" : DEFAULT_VOICE,
    motion: r.motion === "less" ? "less" : "auto",
    bubbles: r.bubbles === "longer" || r.bubbles === "longest" ? r.bubbles : "normal",
    contrast: r.contrast === "more" ? "more" : "auto",
    colors: r.colors === "safe" ? "safe" : "usual",
    font: r.font === "easy" ? "easy" : "usual",
    spacing: r.spacing === "roomy" ? "roomy" : "usual",
    targets: r.targets === "big" ? "big" : "usual",
    focus: r.focus === "bold" ? "bold" : "usual",
    videos: r.videos === "tap" ? "tap" : "auto",
    stretch: r.stretch === "lighter" || r.stretch === "still" ? r.stretch : "full",
    keys: r.keys !== false,
  };
}

let cached: Access | null = null;
if (typeof window !== "undefined") {
  // Another tab, or the account's copy arriving (prefsSync sends a storage event per key).
  window.addEventListener("storage", (e) => {
    if (e.key !== null && e.key !== ACCESS_KEY) return;
    cached = null;
    const now = readAccess();
    paintAccess(now);
    window.dispatchEvent(new CustomEvent(ACCESS_EVENT, { detail: now }));
  });
}

export function readAccess(): Access {
  if (cached) return cached;
  try {
    cached = cleanAccess(JSON.parse(localStorage.getItem(ACCESS_KEY) || "null"));
  } catch {
    cached = { ...DEFAULT_ACCESS };
  }
  return cached;
}

/** Puts them on the page: the text size, the motion setting and the PAINTED ones, on <html>. */
export function paintAccess(a: Access = readAccess()): void {
  if (typeof document === "undefined") return;
  const root = document.documentElement;
  if (a.textSize === 1) root.style.removeProperty("--ts");
  else root.style.setProperty("--ts", String(a.textSize));
  if (a.motion === "less") root.setAttribute("data-motion", "less");
  else root.removeAttribute("data-motion");
  for (const [key, on] of Object.entries(PAINTED) as [keyof typeof PAINTED, string][]) {
    if (a[key] === on) root.setAttribute(`data-${key}`, on);
    else root.removeAttribute(`data-${key}`);
  }
}

/** Changes some of them, shows the change at once, and keeps it (here and in the account). */
export function saveAccess(patch: Partial<Access>): Access {
  const next = cleanAccess({ ...readAccess(), ...patch });
  cached = next;
  try {
    localStorage.setItem(ACCESS_KEY, JSON.stringify(next));
  } catch {
    // Not kept this time; still applies until the page closes.
  }
  paintAccess(next);
  window.dispatchEvent(new CustomEvent(ACCESS_EVENT, { detail: next }));
  prefsTouched();
  return next;
}

/**
 * Whether to keep motion down: the Less motion setting, or the device asking
 * for reduced motion. Use this everywhere instead of asking the browser.
 */
export function reduceMotion(): boolean {
  if (typeof window === "undefined") return false;
  if (readAccess().motion === "less") return true;
  try {
    return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  } catch {
    return false;
  }
}

/**
 * Whether this part of the app stretches out of him or your tab (true) or
 * just fades in (false), by the "How much they stretch" setting and Less
 * motion. Tips and the text box stretch in Full and Lighter; the listening
 * bar, his work bar and toasts only in Full.
 */
export function stretchesFor(part: "tip" | "type" | "talk" | "work"): boolean {
  if (typeof window === "undefined" || reduceMotion()) return false;
  const how = readAccess().stretch;
  return how === "full" || (how === "lighter" && (part === "tip" || part === "type"));
}

/**
 * With less motion, things that come and go still fade, this quickly (ms).
 * Matches --less-fade in globals.css: wait this long before removing what's leaving.
 */
export const LESS_FADE_MS = 150;

/** How long a bubble that would stay `ms` stays with the Bubbles setting. */
export function bubbleMs(ms: number): number {
  if (typeof window === "undefined") return ms;
  return ms * BUBBLE_SCALE[readAccess().bubbles];
}

/** Whether he should answer the one-letter review keys (A, C, S, P, X). */
export function singleKeys(): boolean {
  if (typeof window === "undefined") return true;
  return readAccess().keys;
}

/** Whether videos may start by themselves (the Videos setting, and Less motion). */
export function videosPlayThemselves(): boolean {
  if (typeof window === "undefined") return true;
  return readAccess().videos === "auto" && !reduceMotion();
}

/**
 * For the theme script, which runs before anything loads: puts the text
 * size, Less motion and the PAINTED settings on <html> straight from
 * localStorage, so the page never flashes the usual look first.
 */
export const ACCESS_SCRIPT = `try{var a=JSON.parse(localStorage.getItem("${ACCESS_KEY}")||"null");if(a){var s=+a.textSize;if(s>=${TEXT_MIN}&&s<=${TEXT_MAX}&&s!==1)r.style.setProperty("--ts",String(s));if(a.motion==="less")r.setAttribute("data-motion","less");var P=${JSON.stringify(PAINTED)};for(var k in P)if(a[k]===P[k])r.setAttribute("data-"+k,P[k])}}catch(e){}`;
