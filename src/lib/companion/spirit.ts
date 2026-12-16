import { contrast, currentShootColor, mix, onColor, readLook, strongOn } from "@/lib/look";
import type { Personality } from "./lively";
import { FEELINGS_EVENT, feelingsNow, type Feeling, type Feelings } from "./feelings";
import type { FreeSpirit } from "./mood";
import { reduceMotion } from "@/lib/access";

/**
 * His favorite color of the moment (Free spirit). Every few minutes he
 * picks a new color for himself, and with "Both of you" a matching one for
 * your tab too. The app's accents (buttons, chips, focus rings, glows,
 * the bar mark) follow whatever he picks, then he drifts back to your own
 * colors for a while before the next whim. His longer feelings
 * (feelings.ts) tint whatever he's wearing: redder when he's grumpy, grayer
 * when he's hurt, pinker when he's fond, golden when he's proud.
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

/** Pairs that sit well together: [your tab, his body]. Every one is picked for contrast between the two. */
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
 * on screen). With "Just him" your tab keeps your color, so he skips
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
    "--you-strong": strongOn(you, ground, dark ? "#ffffff" : "#000000"),
    "--comp": comp,
    "--comp-strong": strong,
    "--comp-box": strongOn(comp, "#ffffff", "#000000"),
    "--on-peri": onColor(strong),
    "--peri-tint": tint,
    "--peri-ink": strongOn(comp, tint, dark ? "#ffffff" : "#000000"),
  };
}

type HSL = [number, number, number];

/** Hex to [hue 0-360, saturation, lightness]. */
function hexHsl(hex: string): HSL {
  const n = parseInt(hex.slice(1), 16);
  const [r, g, b] = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((v) => v / 255);
  const mx = Math.max(r, g, b);
  const mn = Math.min(r, g, b);
  const l = (mx + mn) / 2;
  const s = mx === mn ? 0 : l > 0.5 ? (mx - mn) / (2 - mx - mn) : (mx - mn) / (mx + mn);
  return [hue(hex) ?? 0, s, l];
}

function hslHex([h, s, l]: HSL): string {
  const q = l < 0.5 ? l * (1 + s) : l + s - l * s;
  const p = 2 * l - q;
  const ch = (t: number) => {
    t = (t + 1) % 1;
    const v = t < 1 / 6 ? p + (q - p) * 6 * t : t < 0.5 ? q : t < 2 / 3 ? p + (q - p) * (2 / 3 - t) * 6 : p;
    return Math.round(Math.max(0, Math.min(1, v)) * 255)
      .toString(16)
      .padStart(2, "0");
  };
  const k = (((h % 360) + 360) % 360) / 360;
  return `#${ch(k + 1 / 3)}${ch(k)}${ch(k - 1 / 3)}`;
}

/** Eases between two colors through their hues (no muddy gray midway). For fades between whims. */
export function blend(a: string, b: string, k: number): string {
  const ha = hue(a);
  const hb = hue(b);
  if (ha == null || hb == null) return mix(a, b, k);
  const [, sa, la] = hexHsl(a);
  const [, sb, lb] = hexHsl(b);
  let dh = hb - ha;
  if (dh > 180) dh -= 360;
  if (dh < -180) dh += 360;
  return hslHex([ha + dh * k, sa + (sb - sa) * k, la + (lb - la) * k]);
}

/**
 * Leans a color toward another without passing through the hues between
 * (teal getting angry goes muted, then red, never green): a plain mix, with
 * the saturation put back. For feelings.
 */
export function lean(a: string, b: string, k: number): string {
  const [h] = hexHsl(mix(a, b, k));
  const [, sa, la] = hexHsl(a);
  const [, sb, lb] = hexHsl(b);
  return hslHex([h, sa + (sb - sa) * k, la + (lb - la) * k]);
}

/** The color each feeling leans toward. Grumpy is a brick red, kept apart from the danger red. Playful shows in how he moves, not in color. */
/** How strong a feeling must be before it shows in his color. */
const FELT = 0.3;
const FEELING_HUES: Partial<Record<Feeling, string>> = { grumpy: "#c4552b", hurt: "#7a879e", fond: "#ff6f9f", proud: "#efb02e" };

/**
 * A pair tinted by his feelings. His strongest feeling, once it reaches 0.3,
 * takes over most of his color (60% at first, all of it at full strength),
 * so you can read it at a glance. With "Both of you" your tab leans the
 * same way at half strength.
 */
export function feelingTint(pair: { you: string; comp: string }, fe: Feelings, fs: Exclude<FreeSpirit, "off">): { you: string; comp: string } {
  const top = (Object.keys(FEELING_HUES) as Feeling[]).filter((k) => fe[k] >= FELT).sort((a, b) => fe[b] - fe[a])[0];
  if (!top) return pair;
  const k = 0.6 + 0.4 * Math.min(1, fe[top]);
  const to = FEELING_HUES[top]!;
  return { comp: lean(pair.comp, to, k), you: fs === "both" ? lean(pair.you, to, k * 0.5) : pair.you };
}

/* ---------- the running whim (browser only) ---------- */

const STYLE_ID = "cc-spirit";
/** Fired on window when a color change has finished, so drawings can redo their eye colors. */
export const SPIRIT_EVENT = "cc-spirit-colors";

const W = {
  fs: "off" as FreeSpirit,
  timer: 0 as ReturnType<typeof setTimeout> | 0,
  raf: 0,
  /** His current whim (before feelings), or null for your own colors. */
  pick: null as SpiritPick,
  /** Where the page's colors are heading, or null for your own colors. */
  shown: null as SpiritPick,
  /** What's on the page this moment (mid-fade too). */
  cur: null as SpiritPick,
  decay: 0 as ReturnType<typeof setInterval> | 0,
  worn: [] as string[],
  count: 0,
  busyAt: 0,
  watch: null as MutationObserver | null,
};

const ease = (k: number) => (k < 0.5 ? 2 * k * k : 1 - (-2 * k + 2) ** 2 / 2);
const reduced = () => {
  try {
    return reduceMotion();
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
  W.cur = pair;
  let el = document.getElementById(STYLE_ID);
  if (!pair) {
    el?.remove();
    return;
  }
  const root = document.documentElement;
  const ground = getComputedStyle(root).getPropertyValue("--ground").trim();
  const vars = spiritVars(pair.you, pair.comp, /^#[0-9a-f]{6}$/i.test(ground) ? ground : root.classList.contains("dark") ? "#0c0c0d" : "#fafaf9", root.classList.contains("dark"));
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
  const same = (a: SpiritPick, b: SpiritPick) => a === b || (!!a && !!b && a.you === b.you && a.comp === b.comp);
  if (same(to, W.shown)) return;
  cancelAnimationFrame(W.raf);
  const home = mine();
  const from = W.cur ?? home;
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
  W.pick = pick;
  show();
  const [lo, hi] = HOLD[readLook().personality] ?? HOLD.curious;
  // Home visits are shorter: he's itching to try something new.
  schedule((lo + Math.random() * (hi - lo)) * (pick ? 1 : 0.5));
}

/** Puts his whim, tinted by how he feels, on the page (or your own colors when there's neither). */
function show(): void {
  if (W.fs === "off") return;
  const fe = feelingsNow();
  const tinted = Object.keys(FEELING_HUES).some((k) => fe[k as Feeling] >= FELT);
  if (!W.pick && !tinted) return fadeTo(null);
  fadeTo(feelingTint(W.pick ?? mine(), fe, W.fs));
}

const busy = () => (W.busyAt = performance.now());
const onFeelings = () => show();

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
    W.pick = null;
    write(null);
    clearInterval(W.decay);
    window.removeEventListener(FEELINGS_EVENT, onFeelings);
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
    window.addEventListener(FEELINGS_EVENT, onFeelings);
    // Feelings fade over minutes, so the tint is redone every minute.
    W.decay = setInterval(() => !document.hidden && show(), 60000);
    show();
    // Just switched on: he tries his first color soon, so you see it.
    W.count = 0;
    schedule(4);
  } else if (fs === "him" && W.pick) {
    // "Both of you" to "Just him": your tab goes home now, he keeps his color.
    W.pick = { you: mine().you, comp: W.pick.comp };
    show();
  } else if (fs === "him") show(); else if (fs === "both") schedule(4);
}

/** Exported for tests: is this pair readable as buttons on that ground? */
export function readable(comp: string, ground: string, dark: boolean): boolean {
  const v = spiritVars("#f28c38", comp, ground, dark);
  return contrast(v["--comp-strong"], ground) >= 4.5 && contrast(v["--on-peri"], v["--comp-strong"]) >= 4.5 && contrast(v["--peri-ink"], v["--peri-tint"]) >= 4.5;
}
