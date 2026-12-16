import { useEffect, useState } from "react";
import type { Personality } from "./companion/lively";
import { CINEMA } from "./mark";
import { readThemeChoice, type ThemeChoice } from "./theme";
import { prefsTouched } from "@/lib/prefsSync";
import { isLandingPage } from "@/lib/publicPages";

/**
 * Make it yours: the pair's colors, the companion's name and personality,
 * and the look of the app (including "Match my editing app"). Kept in this
 * browser, like the companion's mode.
 *
 * Everything that reaches the page goes through paint(), which sets the
 * personal colors (and, matching an editor, its greys) on <html>. paint()
 * also leaves a copy for THEME_SCRIPT, so the next page load paints the same
 * colors before React starts and nothing flashes.
 *
 * Rule: personal colors touch only the companion, progress and the one "yes"
 * action. Ground, ink, lines and danger stay system colors (an editor's
 * greys replace the greys, never the signals).
 */

export type ColorFrom = "work" | "shoot" | "pick";
export type { Personality };
export type EditorKey = "lrc" | "lr" | "ps" | "dr" | "pr" | "fcp" | "cc";
export type EditorMode = "dark" | "light";

export type Pronoun = "he" | "she" | "they";

const SWAPS: Record<Exclude<Pronoun, "he">, Record<string, string>> = {
  she: { he: "she", him: "her", his: "her", himself: "herself", "he's": "she's", "he'd": "she'd", "he'll": "she'll" },
  they: { he: "they", him: "them", his: "their", himself: "themselves", "he's": "they're", "he'd": "they'd", "he'll": "they'll" },
};
/** Verbs that don't just drop their "s" after "they". */
const PLURAL: Record<string, string> = { has: "have", is: "are", does: "do", goes: "go", was: "were" };

/** "flies" -> "fly", "watches" -> "watch", "picks" -> "pick": the verb as it goes after "they". */
function plural(verb: string): string {
  const low = verb.toLowerCase();
  if (PLURAL[low]) return PLURAL[low];
  if (/[^aeiou]ies$/.test(low)) return verb.slice(0, -3) + "y";
  if (/(ch|sh|ss|x|z)es$/.test(low)) return verb.slice(0, -2);
  if (/[^s]s$/.test(low)) return verb.slice(0, -1);
  return verb;
}

/**
 * The app's sentences about the companion are written with "he". When
 * Settings > Companion says "she" or "they", this turns them round: "Tap him
 * any time for his tips" becomes "Tap her any time for her tips", and "he
 * flies over" becomes "they fly over". Capitals are kept.
 */
export function forThem(text: string, pronoun: Pronoun): string {
  if (pronoun === "he") return text;
  const swaps = SWAPS[pronoun];
  let out = text;
  if (pronoun === "they") {
    // "he flies" -> "they fly", "he always comes" -> "they always come".
    out = out.replace(/\b([Hh]e) ((?:always|also|still|just|only|never|often|then|really) )?([a-z]+s)\b/g, (_, he: string, adverb: string | undefined, verb: string) => `${he} ${adverb ?? ""}${plural(verb)}`);
  }
  return out.replace(/\b(he|him|his|himself)(['’](s|d|ll))?\b/gi, (word) => {
    const swap = swaps[word.replace("’", "'").toLowerCase()];
    if (!swap) return word;
    const kept = word.includes("’") ? swap.replace("'", "’") : swap;
    return word[0] === word[0].toUpperCase() ? kept[0].toUpperCase() + kept.slice(1) : kept;
  });
}

export interface Look {
  from: ColorFrom;
  you: string;
  comp: string;
  /** The companion's name; empty means "Your companion". */
  name: string;
  personality: Personality;
  /** He, she or they: the words the app uses for the companion. "She" has lashes; "they" picks either eyes (eyeStyle). */
  pronoun: Pronoun;
  /** For "they": which eyes, the simple ones ("he") or with lashes ("she"). He and she always have their own. */
  eyeStyle: "simple" | "lashes";
  /** The editor to match, or "auto" for the one each shoot came from. */
  editor: EditorKey | "auto";
  editorMode: EditorMode;
}

export const DEFAULT_LOOK: Look = {
  from: "work",
  you: CINEMA.you,
  comp: CINEMA.companion,
  name: "",
  personality: "curious",
  pronoun: "he",
  eyeStyle: "simple",
  editor: "auto",
  editorMode: "dark",
};

/** [ground, surface, raised, line, ink, muted] in each editor's dark and light looks. */
export const EDITORS: Record<EditorKey, { name: string; dark: string[]; light: string[] }> = {
  lrc: { name: "Lightroom Classic", dark: ["#262626", "#323232", "#3b3b3b", "#474747", "#e4e4e4", "#a6a6a6"], light: ["#e4e4e4", "#f0f0f0", "#d6d6d6", "#c2c2c2", "#1e1e1e", "#5a5a5a"] },
  lr: { name: "Lightroom", dark: ["#1c1c1c", "#262626", "#303030", "#3c3c3c", "#ececec", "#a3a3a3"], light: ["#f3f3f3", "#ffffff", "#e8e8e8", "#d4d4d4", "#1b1b1b", "#5f5f5f"] },
  ps: { name: "Photoshop", dark: ["#282828", "#323232", "#3c3c3c", "#4a4a4a", "#e8e8e8", "#a9a9a9"], light: ["#e8e8e8", "#f5f5f5", "#dbdbdb", "#c6c6c6", "#1d1d1d", "#5d5d5d"] },
  dr: { name: "DaVinci Resolve", dark: ["#1b1b1e", "#27272b", "#303035", "#3b3b41", "#e7e7eb", "#9c9ca5"], light: ["#e6e6ea", "#f3f3f6", "#d9d9de", "#c5c5cc", "#1c1c20", "#5d5d66"] },
  pr: { name: "Premiere Pro", dark: ["#1d1d1d", "#252525", "#2f2f2f", "#3a3a3a", "#e9e9e9", "#a0a0a0"], light: ["#ececec", "#f8f8f8", "#e0e0e0", "#cbcbcb", "#1a1a1a", "#5c5c5c"] },
  fcp: { name: "Final Cut Pro", dark: ["#1e1e1f", "#2a2a2c", "#333336", "#404044", "#e8e8ea", "#9e9ea4"], light: ["#ececee", "#fafafa", "#e1e1e4", "#cdcdd2", "#1c1c1e", "#606066"] },
  cc: { name: "CapCut", dark: ["#121214", "#1d1d21", "#26262b", "#323238", "#f1f1f3", "#9a9aa3"], light: ["#f2f3f5", "#ffffff", "#e7e8ec", "#d3d5db", "#16161a", "#5f6068"] },
};
export const EDITOR_KEYS = Object.keys(EDITORS) as EditorKey[];

export const LOOK_KEY = "cc-look";
const LOOK_EVENT = "cc-look";
/** What paint() last put on the page, for THEME_SCRIPT. */
export const PAINT_KEY = "cc-paint";
const LAST_EDITOR_KEY = "cc-last-editor";

const HEX = /^#[0-9a-f]{6}$/i;
const pick = <T extends string>(v: unknown, list: readonly T[], fallback: T): T => (list.includes(v as T) ? (v as T) : fallback);

export function cleanLook(raw: unknown): Look {
  const o = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  return {
    from: pick(o.from, ["work", "shoot", "pick"] as const, DEFAULT_LOOK.from),
    you: typeof o.you === "string" && HEX.test(o.you) ? o.you.toLowerCase() : DEFAULT_LOOK.you,
    comp: typeof o.comp === "string" && HEX.test(o.comp) ? o.comp.toLowerCase() : DEFAULT_LOOK.comp,
    name: typeof o.name === "string" ? o.name.trim().slice(0, 16) : "",
    personality: pick(o.personality, ["curious", "easy", "playful"] as const, DEFAULT_LOOK.personality),
    pronoun: pick(o.pronoun, ["he", "she", "they"] as const, DEFAULT_LOOK.pronoun),
    eyeStyle: pick(o.eyeStyle, ["simple", "lashes"] as const, DEFAULT_LOOK.eyeStyle),
    editor: pick(o.editor, ["auto", ...EDITOR_KEYS] as const, "auto"),
    editorMode: pick(o.editorMode, ["dark", "light"] as const, "dark"),
  };
}

export function readLook(): Look {
  try {
    return cleanLook(JSON.parse(localStorage.getItem(LOOK_KEY) ?? "{}"));
  } catch {
    return { ...DEFAULT_LOOK };
  }
}

/** False when this browser couldn't keep it (it still shows for this visit). */
export function saveLook(look: Look): boolean {
  let kept = true;
  try {
    const next = JSON.stringify(cleanLook(look));
    if (localStorage.getItem(LOOK_KEY) !== next) {
      localStorage.setItem(LOOK_KEY, next);
      prefsTouched();
    }
  } catch {
    kept = false;
  }
  window.dispatchEvent(new CustomEvent(LOOK_EVENT));
  paint();
  return kept;
}

/** The saved look, kept current when Settings changes it. Defaults until the browser says. */
export function useLook(): Look {
  const [look, setLook] = useState<Look>(DEFAULT_LOOK);
  useEffect(() => {
    const update = () => setLook(readLook());
    update();
    window.addEventListener(LOOK_EVENT, update);
    window.addEventListener("storage", update);
    return () => {
      window.removeEventListener(LOOK_EVENT, update);
      window.removeEventListener("storage", update);
    };
  }, []);
  return look;
}

/**
 * Whether the companion has lashes (she, or they with lashes picked). The companion is
 * drawn every frame, so this keeps the answer instead of reading storage
 * each time; saving a look or another tab changing it refreshes it.
 */
/** She has lashes; he doesn't; they have whichever eyes were picked. */
export function hasLashes(look: Pick<Look, "pronoun" | "eyeStyle">): boolean {
  return look.pronoun === "she" || (look.pronoun === "they" && look.eyeStyle === "lashes");
}

let lashes: boolean | null = null;
let listening = false;
export function companionHasLashes(): boolean {
  if (typeof window === "undefined") return false;
  if (!listening) {
    listening = true;
    const forget = () => {
      lashes = null;
    };
    window.addEventListener(LOOK_EVENT, forget);
    window.addEventListener("storage", forget);
  }
  if (lashes === null) lashes = hasLashes(readLook());
  return lashes;
}

/** "Your companion", or the name you gave him. */
export function companionName(look: Look = readLook()): string {
  return look.name || "Your companion";
}

/* ---------- the shoot on screen ---------- */

/**
 * The shoot being reviewed: where it came from (for Match my editing app)
 * and its color (for "Each shoot"). Not saved: it lasts while the page is open.
 */
export interface ShootLook {
  source?: "lightroom" | "resolve";
  color?: string;
}

let shoot: ShootLook | null = null;

export function setShootLook(next: ShootLook | null): void {
  shoot = next;
  if (next?.source) {
    try {
      localStorage.setItem(LAST_EDITOR_KEY, next.source === "resolve" ? "dr" : "lrc");
    } catch {
      // Other pages fall back to Lightroom Classic.
    }
  }
  paint();
}

/** The color of the shoot on screen, if it has one (Free spirit sometimes borrows it). */
export function currentShootColor(): string | null {
  return shoot?.color ?? null;
}

/** The editor matched right now: the one you chose, the shoot's, or the one you used last. */
export function editorNow(look: Look = readLook()): EditorKey {
  if (look.editor !== "auto") return look.editor;
  if (shoot?.source) return shoot.source === "resolve" ? "dr" : "lrc";
  try {
    const last = localStorage.getItem(LAST_EDITOR_KEY);
    if (last && (EDITOR_KEYS as string[]).includes(last)) return last as EditorKey;
  } catch {
    // Lightroom Classic.
  }
  return "lrc";
}

/* ---------- colors ---------- */

type RGB = [number, number, number];
const rgb = (hex: string): RGB => {
  const n = parseInt(hex.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
};
const hex = ([r, g, b]: RGB) => "#" + [r, g, b].map((v) => Math.round(Math.max(0, Math.min(255, v))).toString(16).padStart(2, "0")).join("");
export const mix = (a: string, b: string, t: number) => {
  const x = rgb(a);
  const y = rgb(b);
  return hex([x[0] + (y[0] - x[0]) * t, x[1] + (y[1] - x[1]) * t, x[2] + (y[2] - x[2]) * t]);
};
const lum = (c: string) => {
  const ch = rgb(c).map((v) => {
    const s = v / 255;
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * ch[0] + 0.7152 * ch[1] + 0.0722 * ch[2];
};
export const contrast = (a: string, b: string) => {
  const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p);
  return (x + 0.05) / (y + 0.05);
};

/** The color moved toward `to` until text in it passes 4.6:1 on `on`. */
export function strongOn(color: string, on: string, to: string): string {
  let c = color;
  for (let i = 1; i <= 20 && contrast(c, on) < 4.6; i++) c = mix(color, to, i * 0.05);
  return c;
}

/** Ink or white, whichever reads better on the color; black when neither reaches 4.5:1 (mid grays). */
export function onColor(color: string): string {
  const ink = contrast(color, "#191816");
  const white = contrast(color, "#ffffff");
  if (Math.max(ink, white) < 4.5) return "#000000";
  return ink >= white ? "#191816" : "#ffffff";
}

/* ---------- painting ---------- */

const LIGHT_GROUND = "#ffffff";
const DARK_GROUND = "#0c0c0d";

/** Every property paint() may set, so it can clear what no longer applies. */
const PAINTED = [
  "--you",
  "--on-you",
  "--you-strong",
  "--comp",
  "--comp-box",
  "--comp-strong",
  "--on-peri",
  "--ground",
  "--surface-color",
  "--raised",
  "--line",
  "--line-strong",
  "--ink",
  "--ink-muted",
  "--input-ground",
  "--photo-mat",
  "--voice-shade",
  "--voice-field",
  ...[50, 100, 200, 300, 400, 500, 600, 700, 800, 900, 950].map((n) => `--color-stone-${n}`),
  "--color-neutral-900",
];

/** The personal colors, for a light or a dark page. Empty for the Cinema pair (the stylesheet has them tuned). */
function personalVars(you: string, comp: string, dark: boolean): Record<string, string> {
  const vars: Record<string, string> = {};
  if (you !== CINEMA.you) {
    vars["--you"] = you;
    vars["--on-you"] = onColor(you);
    // Your tab's color as words on the page ("your tab" in text), at 4.6:1.
    vars["--you-strong"] = dark ? strongOn(you, DARK_GROUND, "#ffffff") : strongOn(you, LIGHT_GROUND, "#000000");
  }
  if (comp !== CINEMA.companion) {
    vars["--comp"] = comp;
    const strong = dark ? strongOn(comp, DARK_GROUND, "#ffffff") : strongOn(comp, LIGHT_GROUND, "#000000");
    vars["--comp-strong"] = strong;
    vars["--on-peri"] = onColor(strong);
    // His box (tips, work bar, toasts): his color, deepened only as far as white words need (4.6:1).
    vars["--comp-box"] = strongOn(comp, "#ffffff", "#000000");
  }
  return vars;
}

/** An editor's greys, spread over the grey scale the components use. */
export function editorVars(key: EditorKey, mode: EditorMode): Record<string, string> {
  const [g, s, r, l, i, m] = EDITORS[key][mode];
  const dark = mode === "dark";
  const stone = dark
    ? [mix(g, "#000000", 0.15), r, l, mix(l, m, 0.3), mix(l, m, 0.6), mix(l, m, 0.85), m, mix(m, i, 0.55), mix(m, i, 0.8), i, mix(i, "#ffffff", 0.5)]
    : [g, r, l, mix(l, m, 0.35), mix(l, m, 0.7), mix(m, i, 0.15), m, mix(m, i, 0.55), mix(m, i, 0.8), i, mix(i, "#000000", 0.5)];
  const vars: Record<string, string> = {
    "--ground": g,
    "--surface-color": s,
    "--raised": r,
    "--line": l,
    "--line-strong": mix(l, m, 0.35),
    "--ink": i,
    "--ink-muted": m,
    "--input-ground": dark ? mix(g, "#000000", 0.2) : mix(g, r, 0.5),
    "--photo-mat": r,
    "--voice-shade": dark ? mix(g, "#000000", 0.3) : r,
    "--voice-field": dark ? mix(g, "#000000", 0.5) : mix(r, l, 0.5),
    "--color-neutral-900": i,
  };
  [50, 100, 200, 300, 400, 500, 600, 700, 800, 900, 950].forEach((n, k) => (vars[`--color-stone-${n}`] = stone[k]));
  return vars;
}

export interface PaintState {
  theme: ThemeChoice;
  look: Look;
}

function prefersDark(): boolean {
  try {
    return window.matchMedia("(prefers-color-scheme: dark)").matches;
  } catch {
    return false;
  }
}

/** Puts the look on the page: dark or light, the editor's greys, the personal colors. */
export function paint(state: PaintState = { theme: readThemeChoice(), look: readLook() }): void {
  if (typeof document === "undefined") return;
  // The public landing page starts everyone the same: Cinema, light or dark as the device is (Ryan).
  // Whatever this browser saved (someone who signed in here) waits for the app, and its replay copy is left alone.
  const visitor = isLandingPage(location.pathname);
  const { theme, look } = visitor ? { theme: "auto" as const, look: { ...DEFAULT_LOOK, from: "pick" as const } } : state;
  const comp = look.from === "shoot" && shoot?.color ? shoot.color : look.comp;
  const editor = theme === "tool" ? editorNow(look) : null;
  const dark = editor ? look.editorMode === "dark" : theme === "dark" || (theme === "auto" && prefersDark());
  const vars = { ...(editor ? editorVars(editor, look.editorMode) : {}), ...personalVars(look.you, comp, dark) };
  const root = document.documentElement;
  root.classList.toggle("dark", dark);
  if (editor) root.dataset.editor = editor;
  else delete root.dataset.editor;
  for (const k of PAINTED) {
    if (vars[k]) root.style.setProperty(k, vars[k]);
    else root.style.removeProperty(k);
  }
  // For the next page load: both versions of the personal colors (Auto can change before then), and the editor's.
  if (visitor) return;
  try {
    const saved = {
      mode: theme === "tool" ? look.editorMode : theme,
      light: personalVars(look.you, look.comp, false),
      dark: personalVars(look.you, look.comp, true),
      editor: editor ? editorVars(editor, look.editorMode) : null,
    };
    localStorage.setItem(PAINT_KEY, JSON.stringify(saved));
  } catch {
    // The stylesheet's colors show first next time.
  }
}

/* ---------- colors from photos ---------- */

const swatchCache = new Map<string, Promise<string[]>>();

/**
 * Up to five colors that stand out in a photo (bright and saturated enough
 * to carry a square), most striking first. Runs on the small thumbnail.
 */
export function photoSwatches(url: string): Promise<string[]> {
  const cached = swatchCache.get(url);
  if (cached) return cached;
  const job = new Promise<string[]>((resolve) => {
    const img = new Image();
    img.decoding = "async";
    img.onload = () => {
      try {
        const N = 48;
        const c = document.createElement("canvas");
        c.width = c.height = N;
        const x = c.getContext("2d", { willReadFrequently: true });
        if (!x) return resolve([]);
        x.drawImage(img, 0, 0, N, N);
        resolve(swatchesFrom(x.getImageData(0, 0, N, N).data));
      } catch {
        resolve([]);
      }
    };
    img.onerror = () => resolve([]);
    img.src = url;
  });
  swatchCache.set(url, job);
  return job;
}

/** RGBA pixels -> distinct, usable colors. Exported for tests. */
export function swatchesFrom(data: ArrayLike<number>): string[] {
  const bins = new Map<number, { n: number; r: number; g: number; b: number }>();
  for (let p = 0; p + 3 < data.length; p += 4) {
    const [r, g, b] = [data[p], data[p + 1], data[p + 2]];
    const key = ((r >> 5) << 6) | ((g >> 5) << 3) | (b >> 5);
    const bin = bins.get(key) ?? { n: 0, r: 0, g: 0, b: 0 };
    bin.n++;
    bin.r += r;
    bin.g += g;
    bin.b += b;
    bins.set(key, bin);
  }
  const scored = [...bins.values()]
    .map((bin) => {
      const c: RGB = [bin.r / bin.n, bin.g / bin.n, bin.b / bin.n];
      const max = Math.max(...c);
      const min = Math.min(...c);
      const sat = max === 0 ? 0 : (max - min) / max;
      const light = max / 255;
      // Bright enough and saturated: near-black and grays (white included) don't make good squares.
      const usable = light > 0.28 && sat > 0.22;
      return { c, score: usable ? Math.sqrt(bin.n) * (0.4 + sat) * (0.5 + light) : 0 };
    })
    .filter((s) => s.score > 0)
    .sort((a, b) => b.score - a.score);
  const out: RGB[] = [];
  for (const s of scored) {
    if (out.every((o) => Math.hypot(o[0] - s.c[0], o[1] - s.c[1], o[2] - s.c[2]) > 60)) out.push(s.c);
    if (out.length === 5) break;
  }
  // Lift dull picks a little, so a square never looks muddy.
  return out.map((c) => {
    const h = hex(c);
    return lum(h) < 0.08 ? mix(h, "#ffffff", 0.25) : h;
  });
}
