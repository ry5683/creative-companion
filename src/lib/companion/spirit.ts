import { contrast, currentShootColor, mix, onColor, readLook, strongOn } from "@/lib/look";
import type { Personality } from "./lively";
import type { FreeSpirit } from "./mood";

/**
 * His favorite color of the moment (Free spirit). Every few minutes he
 * picks a new color for himself, and with "Both of you" a matching one for
 * your square too. The app's accents (buttons, chips, focus rings, glows,
 * the bar mark) follow whatever he picks, then he drifts back to your own
 * colors for a while before the next whim.
 *
 * Rules:
 * - Only the accent layer changes. Text, backgrounds, lines and danger red
 *   keep the system colors, and every pick is deepened or lifted until
 *   button text still passes contrast (the same strongOn() as your colors).
 * - Changes cross-fade slowly (instant with reduced motion), never while
 *   you are in the middle of a tap or typing, and never in Quiet mode.
 * - Free spirit off puts your chosen colors straight back.
 * - Like his mood, it's body language only: his help never changes.
 *
 * How it reaches the page: a <style id="cc-spirit"> with `!important`
 * custom properties on :root. That sits above the inline colors paint()
 * (lib/look) puts on <html>, so the two never fight, and removing the
 * element is all it takes to go back.
 */

/** Pairs that sit well together: [your square, his body]. Every one is picked for contrast between the two. */
export const SPIRIT_PAIRS: readonly (readonly [string, string])[] = [
  ["#f2a03d", "#c44569"], // sunset
  ["#f5c04a", "#2f7de1"], // ocean
  ["#e8743b", "#2f9e62"], // forest
  ["#ffb547", "#8a4fd8"], // berry
  ["#ff7a8a", "#2fa9b8"], // candy
  ["#7fc8f8", "#e0533d"], // citrus sky
  ["#ff8c5a", "#1a8fb7"], // lagoon
  ["#f0c419", "#9b3d8f"], // plum
  ["#ff6f61", "#2fae84"], // mint
  ["#ffa94d", "#5b5fd6"], // dusk
];

/** How long he keeps a color (seconds, min and max), by personality: playful ones change their minds more. */
const HOLD: Record<Personality, [number, number]> = {
  playful: [70, 150],
  curious: [120, 240],
  easy: [210, 420],
};

/** How long a cross-fade takes, in seconds. */
const FADE = 2.4;

/** One color moment: a pair of colors, or null for "your own colors". */
export type SpiritPick = { you: string; comp: string } | null;

/** Hue in degrees, or null for grays. */
function hue(hex: string): number | null {
  const n = parseInt(hex.slice(1), 16);
  const [r, g, b] = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((v) => v / 255);
  const mx = Math.max(r, g, b);
  const d = mx - Math.min(r, g, b);
  if (d < 0.08) return null;
  const h = mx === r ? ((g - b) / d + 6) % 6 : mx === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return h * 60;
}
const hueGap = (a: string, b: string) => {
  const x = hue(a);
  const y = hue(b);
  if (x == null || y == null) return 180;
  const d = Math.abs(x - y) % 360;
  return Math.min(d, 360 - d);
};

/**
 * His next color. Every fourth change he comes home to your colors;
 * otherwise he takes one he hasn't worn lately (sometimes one from the shoot
 * on screen). With "Just him" your square keeps your color, so he skips
 * colors too close to it to tell the two of you apart.
 */
export function nextPick(opts: { fs: Exclude<FreeSpirit, "off">; mine: { you: string; comp: string }; worn: string[]; count: number; shoot?: string | null; roll?: number }): SpiritPick {
  const { fs, mine, worn, count, shoot } = opts;
  const roll = opts.roll ?? Math.random();
  if (count % 4 === 3) return null;
  let pairs = SPIRIT_PAIRS.map(([you, comp]) => ({ you: fs === "both" ? you : mine.you, comp }));
  if (shoot && /^#[0-9a-f]{6}$/i.test(shoot)) pairs.push({ you: mine.you, comp: shoot.toLowerCase() });
  pairs = pairs.filter((p) => hueGap(p.comp, p.you) >= 40 && hueGap(p.comp, mine.comp) >= 20);
  if (!pairs.length) return null;
  // Least recently worn first; he picks among the three freshest.
  const age = (c: string) => {
    const i = worn.lastIndexOf(c);
    return i < 0 ? -1 : i;
  };
  pairs.sort((a, b) => age(a.comp) - age(b.comp));
  return pairs[Math.min(pairs.length - 1, Math.floor(roll * Math.min(3, pairs.length)))];
}

/**
 * The accent tokens for a pair on a given page ground. Text colors are
 * derived so they pass 4.6:1: --comp-strong on the ground, --peri-ink on the
 * tint, and --on-peri / --on-you on the filled buttons and squares.
 */
export function spiritVars(you: string, comp: string, ground: string, dark: boolean): Record<string, string> {
  const strong = strongOn(comp, ground, dark ? "#ffffff" : "#000000");
  const tint = mix(comp, ground, dark ? 0.84 : 0.88);
  return {
    "--you": you,
    "--on-you": onColor(you),
    "--comp": comp,
    "--comp-strong": strong,
    "--on-peri": onColor(strong),
    "--peri-tint": tint,
    "--peri-ink": strongOn(comp, tint, dark ? "#ffffff" : "#000000"),
  };
}

/** Eases between two colors through their hues (no muddy gray midway). */
export function blend(a: string, b: string, k: number): string {
  const ha = hue(a);
  const hb = hue(b);
  if (ha == null || hb == null) return mix(a, b, k);
  const toHsl = (hex: string) => {
    const n = parseInt(hex.slice(1), 16);
    const [r, g, bl] = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((v) => v / 255);
    const mx = Math.max(r, g, bl);
    const mn = Math.min(r, g, bl);
    const l = (mx + mn) / 2;
    const s = mx === mn ? 0 : l > 0.5 ? (mx - mn) / (2 - mx - mn) : (mx - mn) / (mx + mn);
    return [s, l];
  };
  const [sa, la] = toHsl(a);
  const [sb, lb] = toHsl(b);
  let dh = hb - ha;
  if (dh > 180) dh -= 360;
  if (dh < -180) dh += 360;
  const h = (((ha + dh * k) % 360) + 360) % 360;
  const s = sa + (sb - sa) * k;
  const l = la + (lb - la) * k;
  // HSL back to hex.
  const q = l < 0.5 ? l * (1 + s) : l + s - l * s;
  const p = 2 * l - q;
  const ch = (t: number) => {
    t = (t + 1) % 1;
    const v = t < 1 / 6 ? p + (q - p) * 6 * t : t < 0.5 ? q : t < 2 / 3 ? p + (q - p) * (2 / 3 - t) * 6 : p;
    return Math.round(Math.max(0, Math.min(1, v)) * 255)
      .toString(16)
      .padStart(2, "0");
  };
  return `#${ch(h / 360 + 1 / 3)}${ch(h / 360)}${ch(h / 360 - 1 / 3)}`;
}

/* ---------- the running whim (browser only) ---------- */

const STYLE_ID = "cc-spirit";
/** Fired on window when a color change has finished, so drawings can redo their eye colors. */
export const SPIRIT_EVENT = "cc-spirit-colors";

const W = {
  fs: "off" as FreeSpirit,
  timer: 0 as ReturnType<typeof setTimeout> | 0,
  raf: 0,
  /** What's on the page now, or null for your own colors. */
  shown: null as SpiritPick,
  worn: [] as string[],
  count: 0,
  busyAt: 0,
  watch: null as MutationObserver | null,
};

const ease = (k: number) => (k < 0.5 ? 2 * k * k : 1 - (-2 * k + 2) ** 2 / 2);
const reduced = () => {
  try {
    return matchMedia("(prefers-reduced-motion: reduce)").matches;
  } catch {
    return false;
  }
};

/** Your own colors as painted right now (without his). */
function mine(): { you: string; comp: string } {
  const el = document.getElementById(STYLE_ID);
  if (el) el.remove();
  const cs = getComputedStyle(document.documentElement);
  const out = { you: cs.getPropertyValue("--you").trim() || "#f28c38", comp: cs.getPropertyValue("--comp").trim() || "#17a398" };
  if (el) document.head.appendChild(el);
  return out;
}

function write(pair: SpiritPick): void {
  let el = document.getElementById(STYLE_ID);
  if (!pair) {
    el?.remove();
    return;
  }
  const root = document.documentElement;
  const ground = getComputedStyle(root).getPropertyValue("--ground").trim();
  const vars = spiritVars(pair.you, pair.comp, /^#[0-9a-f]{6}$/i.test(ground) ? ground : root.classList.contains("dark") ? "#121210" : "#f4f1ea", root.classList.contains("dark"));
  if (!el) {
    el = document.createElement("style");
    el.id = STYLE_ID;
    document.head.appendChild(el);
  }
  el.textContent = `:root{${Object.entries(vars)
    .map(([k, v]) => `${k}:${v} !important`)
    .join(";")}}`;
}

/** Cross-fades from what's shown to `to` (null: your colors). */
function fadeTo(to: SpiritPick): void {
  cancelAnimationFrame(W.raf);
  const home = mine();
  const from = W.shown ?? home;
  const target = to ?? home;
  W.shown = to;
  const done = () => {
    W.raf = 0;
    write(to);
    window.dispatchEvent(new CustomEvent(SPIRIT_EVENT));
  };
  if (reduced()) return done();
  const t0 = performance.now();
  const step = () => {
    const k = Math.min(1, (performance.now() - t0) / (FADE * 1000));
    if (k >= 1) return done();
    const e = ease(k);
    write({ you: blend(from.you, target.you, e), comp: blend(from.comp, target.comp, e) });
    W.raf = requestAnimationFrame(step);
  };
  W.raf = requestAnimationFrame(step);
}

function schedule(sec: number): void {
  clearTimeout(W.timer);
  W.timer = setTimeout(change, sec * 1000);
}

/** Time for a new whim, unless you're busy or not looking. */
function change(): void {
  if (W.fs === "off") return;
  if (document.hidden || performance.now() - W.busyAt < 3000) return schedule(4);
  const pick = nextPick({ fs: W.fs, mine: mine(), worn: W.worn, count: W.count, shoot: currentShootColor() });
  W.count++;
  if (pick) W.worn.push(pick.comp);
  if (W.worn.length > 20) W.worn.shift();
  fadeTo(pick);
  const [lo, hi] = HOLD[readLook().personality] ?? HOLD.curious;
  // Home visits are shorter: he's itching to try something new.
  schedule((lo + Math.random() * (hi - lo)) * (pick ? 1 : 0.5));
}

const busy = () => (W.busyAt = performance.now());

/**
 * Turns his color whims on or off. Called whenever Free spirit or the
 * companion's mode changes; Quiet mode counts as off.
 */
export function setSpirit(fs: FreeSpirit): void {
  if (typeof window === "undefined" || fs === W.fs) return;
  const was = W.fs;
  W.fs = fs;
  if (fs === "off") {
    clearTimeout(W.timer);
    cancelAnimationFrame(W.raf);
    W.raf = 0;
    W.shown = null;
    write(null);
    window.removeEventListener("pointerdown", busy, true);
    window.removeEventListener("keydown", busy, true);
    window.dispatchEvent(new CustomEvent(SPIRIT_EVENT));
    return;
  }
  if (was === "off") {
    if (!W.watch) {
      // Light and dark have different grounds, so redo the text colors when the theme flips.
      W.watch = new MutationObserver(() => W.shown && !W.raf && write(W.shown));
      W.watch.observe(document.documentElement, { attributes: true, attributeFilter: ["class", "data-editor"] });
    }
    window.addEventListener("pointerdown", busy, true);
    window.addEventListener("keydown", busy, true);
    // Just switched on: he tries his first color soon, so you see it.
    W.count = 0;
    schedule(4);
  } else if (fs === "him" && W.shown) {
    // "Both of you" to "Just him": your square goes home now, he keeps his color.
    fadeTo({ you: mine().you, comp: W.shown.comp });
  } else if (fs === "both") schedule(4);
}

/** Exported for tests: is this pair readable as buttons on that ground? */
export function readable(comp: string, ground: string, dark: boolean): boolean {
  const v = spiritVars("#f28c38", comp, ground, dark);
  return contrast(v["--comp-strong"], ground) >= 4.5 && contrast(v["--on-peri"], v["--comp-strong"]) >= 4.5 && contrast(v["--peri-ink"], v["--peri-tint"]) >= 4.5;
}
