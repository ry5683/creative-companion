import { useSyncExternalStore } from "react";
import { CINEMA } from "../mark";
import { prefsTouched } from "../prefsSync";
import type { CompanionMode } from "./store";
import type { FreeSpirit } from "./mood";
import type { ColorFrom, Personality } from "../look";

/**
 * Color mixes: what the two squares wear, and the mixes you make yourself.
 *
 * - 12 preset mixes (Cinema first) are named color pairs. Trying one on
 *   changes only the two colors; his mode and personality stay yours.
 * - Your own mixes bundle everything that makes him yours: both colors,
 *   his personality, and how he behaves (mode and Free spirit). Trying one
 *   on changes all of it.
 *
 * Your mixes are kept in localStorage (cc-themes, a JSON list; the key
 * keeps its old name so mixes saved before still load) and in your
 * account, so every browser you sign in on has them. Saving or deleting a
 * mix happens at once; trying one on only changes the Settings draft,
 * which Save keeps.
 */

export interface CompanionTheme {
  id: string;
  name: string;
  mode: CompanionMode;
  personality: Personality;
  fs: FreeSpirit;
  from: ColorFrom;
  you: string;
  comp: string;
}

/** A preset: a named pair of colors. */
export interface ColorMix {
  id: string;
  name: string;
  you: string;
  comp: string;
}

const KEY = "cc-themes";
export const MAX_THEMES = 12;
export const MAX_THEME_NAME = 24;

/** The 12 preset mixes, Cinema (the app's own pair) first. */
export const PRESET_MIXES: ColorMix[] = [
  { id: "cinema", name: "Cinema", you: CINEMA.you.toLowerCase(), comp: CINEMA.companion.toLowerCase() },
  { id: "golden-hour", name: "Golden hour", you: "#f2a541", comp: "#d9603b" },
  { id: "blue-hour", name: "Blue hour", you: "#f4a259", comp: "#3d5a98" },
  { id: "polaroid", name: "Polaroid", you: "#e94f64", comp: "#3fa7d6" },
  { id: "kodachrome", name: "Kodachrome", you: "#e3b505", comp: "#c2362f" },
  { id: "matcha", name: "Matcha", you: "#8db255", comp: "#2f6f4e" },
  { id: "sea-glass", name: "Sea glass", you: "#7cc6b8", comp: "#2c7da0" },
  { id: "terracotta", name: "Terracotta", you: "#d9734e", comp: "#7a9e7e" },
  { id: "lilac", name: "Lilac", you: "#f2b5a0", comp: "#8f74c9" },
  { id: "neon-night", name: "Neon night", you: "#ff5d8f", comp: "#3a86ff" },
  { id: "quiet-studio", name: "Quiet studio", you: "#8a7f72", comp: "#3f6f8f" },
  { id: "playground", name: "Playground", you: "#e05a7a", comp: "#f2b134" },
];

const HEX = /^#[0-9a-f]{6}$/i;
const MODES: CompanionMode[] = ["lively", "calm", "quiet"];
const PERSONALITIES: Personality[] = ["curious", "easy", "playful"];
const SPIRITS: FreeSpirit[] = ["off", "him", "both"];
const FROMS: ColorFrom[] = ["work", "shoot", "pick"];

/** One saved theme as it is kept, or null when it can't be used. */
function clean(raw: unknown): CompanionTheme | null {
  if (!raw || typeof raw !== "object") return null;
  const t = raw as Record<string, unknown>;
  const name = typeof t.name === "string" ? t.name.trim().slice(0, MAX_THEME_NAME) : "";
  if (!name || typeof t.id !== "string" || !t.id || t.id.startsWith("starter-")) return null;
  if (typeof t.you !== "string" || !HEX.test(t.you) || typeof t.comp !== "string" || !HEX.test(t.comp)) return null;
  const pick = <T extends string>(v: unknown, list: T[]): T => (list.includes(v as T) ? (v as T) : list[0]);
  return {
    id: t.id.slice(0, 40),
    name,
    mode: pick(t.mode, MODES),
    personality: pick(t.personality, PERSONALITIES),
    fs: pick(t.fs, SPIRITS),
    from: pick(t.from, FROMS),
    you: t.you.toLowerCase(),
    comp: t.comp.toLowerCase(),
  };
}

let cache: CompanionTheme[] | null = null;
const listeners = new Set<() => void>();

function read(): CompanionTheme[] {
  if (cache) return cache;
  let list: unknown = [];
  try {
    list = JSON.parse(localStorage.getItem(KEY) ?? "[]");
  } catch {
    list = [];
  }
  cache = Array.isArray(list) ? list.map(clean).filter((t): t is CompanionTheme => !!t).slice(0, MAX_THEMES) : [];
  return cache;
}

/** False when this browser couldn't keep it (it still shows for this visit). */
function write(list: CompanionTheme[]): boolean {
  cache = list;
  let kept = true;
  try {
    localStorage.setItem(KEY, JSON.stringify(list));
  } catch {
    kept = false;
  }
  prefsTouched();
  listeners.forEach((fn) => fn());
  return kept;
}

/** The themes you made, oldest first. Empty on the server. */
export function myThemes(): CompanionTheme[] {
  if (typeof window === "undefined") return [];
  return read();
}

/**
 * Saves a mix under `name`. Editing a mix passes its `id`, so it's updated
 * in place (and may be renamed); otherwise a mix with the same name (any
 * case) is replaced, so saving "Work" again updates it. Returns why it
 * couldn't be saved, or null.
 */
export function saveTheme(theme: Omit<CompanionTheme, "id"> & { id?: string }): string | null {
  const name = theme.name.trim().slice(0, MAX_THEME_NAME);
  if (!name) return "Give your mix a name first.";
  if (PRESET_MIXES.some((t) => t.name.toLowerCase() === name.toLowerCase())) return `“${name}” is one of the preset mixes. Try another name.`;
  if (!HEX.test(theme.you) || !HEX.test(theme.comp)) return "Pick both colors first.";
  const list = read();
  const same = (theme.id && list.find((t) => t.id === theme.id)) || list.find((t) => t.name.toLowerCase() === name.toLowerCase());
  const clash = same && list.find((t) => t.id !== same.id && t.name.toLowerCase() === name.toLowerCase());
  if (clash) return `You already have a mix called “${clash.name}”. Try another name.`;
  if (!same && list.length >= MAX_THEMES) return `You can keep up to ${MAX_THEMES} mixes. Delete one to make room.`;
  const next: CompanionTheme = { ...theme, you: theme.you.toLowerCase(), comp: theme.comp.toLowerCase(), name, id: same ? same.id : `t${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}` };
  const kept = write(same ? list.map((t) => (t.id === same.id ? next : t)) : [...list, next]);
  return kept ? null : "This browser couldn't keep your mix. It's here until you close the page.";
}

export function deleteTheme(id: string): void {
  write(read().filter((t) => t.id !== id));
}

const subscribe = (fn: () => void) => {
  listeners.add(fn);
  // Another tab, or your account's copy arriving (lib/prefsSync.ts), changed them.
  const onStorage = (e: StorageEvent) => {
    if (e.key !== KEY) return;
    cache = null;
    fn();
  };
  window.addEventListener("storage", onStorage);
  return () => {
    listeners.delete(fn);
    window.removeEventListener("storage", onStorage);
  };
};
const none: CompanionTheme[] = [];

/** The themes you made, kept up to date. */
export function useMyThemes(): CompanionTheme[] {
  return useSyncExternalStore(subscribe, read, () => none);
}
