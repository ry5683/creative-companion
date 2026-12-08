import { prefsTouched } from "./prefsSync";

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
 * - motion: "less" calms the whole app whatever the device says: no page
 *   slides, no flights, no loops. "auto" follows the device's own setting.
 * - bubbles: how long his bubbles stay up: normal, twice as long, or three
 *   times as long, for people who read slowly.
 *
 * Kept in this browser (localStorage cc-access) and in your account, so
 * every device you sign in on has them. The theme script (lib/theme.ts)
 * puts --ts and data-motion on <html> before the page paints, so text never
 * jumps size as the page loads.
 */

export interface Access {
  textSize: number;
  readAloud: boolean;
  motion: "auto" | "less";
  bubbles: "normal" | "longer" | "longest";
}

export const ACCESS_KEY = "cc-access";
/** Fired on window when any of them change (detail: the new settings). */
export const ACCESS_EVENT = "cc-access";

export const TEXT_MIN = 0.85;
export const TEXT_MAX = 1.5;
export const DEFAULT_ACCESS: Access = { textSize: 1, readAloud: false, motion: "auto", bubbles: "normal" };

/** How much longer his bubbles stay up. */
export const BUBBLE_SCALE: Record<Access["bubbles"], number> = { normal: 1, longer: 2, longest: 3 };

/** Cleans what was stored (in this browser or the account) into settings that are safe to use. */
export function cleanAccess(raw: unknown): Access {
  const r = raw && typeof raw === "object" ? (raw as Record<string, unknown>) : {};
  const size = typeof r.textSize === "number" && Number.isFinite(r.textSize) ? r.textSize : 1;
  return {
    textSize: Math.round(Math.min(TEXT_MAX, Math.max(TEXT_MIN, size)) * 100) / 100,
    readAloud: r.readAloud === true,
    motion: r.motion === "less" ? "less" : "auto",
    bubbles: r.bubbles === "longer" || r.bubbles === "longest" ? r.bubbles : "normal",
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

/** Puts them on the page: the text size and the motion setting, on <html>. */
export function paintAccess(a: Access = readAccess()): void {
  if (typeof document === "undefined") return;
  const root = document.documentElement;
  if (a.textSize === 1) root.style.removeProperty("--ts");
  else root.style.setProperty("--ts", String(a.textSize));
  if (a.motion === "less") root.setAttribute("data-motion", "less");
  else root.removeAttribute("data-motion");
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

/** How long a bubble that would stay `ms` stays with the Bubbles setting. */
export function bubbleMs(ms: number): number {
  if (typeof window === "undefined") return ms;
  return ms * BUBBLE_SCALE[readAccess().bubbles];
}

/**
 * For the theme script, which runs before anything loads: puts the text
 * size and Less motion on <html> straight from localStorage.
 */
export const ACCESS_SCRIPT = `try{var a=JSON.parse(localStorage.getItem("${ACCESS_KEY}")||"null");if(a){var s=+a.textSize;if(s>=${TEXT_MIN}&&s<=${TEXT_MAX}&&s!==1)r.style.setProperty("--ts",String(s));if(a.motion==="less")r.setAttribute("data-motion","less")}}catch(e){}`;
