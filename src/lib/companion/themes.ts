import { useSyncExternalStore } from "react";
import { CINEMA } from "../mark";
import { prefsTouched } from "../prefsSync";
import type { CompanionMode } from "./store";
import type { FreeSpirit } from "./mood";
import type { ColorFrom, Personality } from "../look";

/**
 * Companion themes: a named bundle of how the companion looks and acts
 * (his mode, personality, Free spirit and both colors), so you can switch
 * between, say, a calm working setup and a playful one in one tap.
 *
 * A few starter themes are built in. The ones you make are kept in
 * localStorage (cc-themes, a JSON list) and in your account, so every
 * browser you sign in on has them. Saving or deleting a theme happens at
 * once; using one only changes the Settings draft, which Save keeps.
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
  /** Built in: can't be deleted. */
  starter?: boolean;
}

const KEY = "cc-themes";
export const MAX_THEMES = 12;
export const MAX_THEME_NAME = 24;

export const STARTER_THEMES: CompanionTheme[] = [
  { id: "starter-cinema", name: "Cinema", mode: "lively", personality: "curious", fs: "off", from: "work", you: CINEMA.you, comp: CINEMA.companion, starter: true },
  { id: "starter-studio", name: "Quiet studio", mode: "calm", personality: "easy", fs: "off", from: "pick", you: "#8a7f72", comp: "#3f6f8f", starter: true },
  { id: "starter-playground", name: "Playground", mode: "lively", personality: "playful", fs: "him", from: "pick", you: "#e05a7a", comp: "#f2b134", starter: true },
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
 * Saves a theme under `name`. A theme with the same name (any case) is
 * replaced, so saving "Work" again updates it. Returns why it couldn't be
 * saved, or null.
 */
export function saveTheme(theme: Omit<CompanionTheme, "id" | "starter">): string | null {
  const name = theme.name.trim().slice(0, MAX_THEME_NAME);
  if (!name) return "Give the theme a name first.";
  if (STARTER_THEMES.some((t) => t.name.toLowerCase() === name.toLowerCase())) return `“${name}” is one of the starter themes. Try another name.`;
  const list = read();
  const same = list.find((t) => t.name.toLowerCase() === name.toLowerCase());
  if (!same && list.length >= MAX_THEMES) return `You can keep up to ${MAX_THEMES} themes. Delete one to make room.`;
  const next: CompanionTheme = { ...theme, name, id: same?.id ?? `t${Date.now().toString(36)}` };
  const kept = write(same ? list.map((t) => (t.id === same.id ? next : t)) : [...list, next]);
  return kept ? null : "This browser couldn't keep the theme. It's here until you close the page.";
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
