import { useSyncExternalStore } from "react";
import { prefsTouched } from "../prefsSync";

/**
 * Your own words: names, brands, places and slang the spell checker should
 * leave alone. You add one with "Add to my words" on a spelling note, and
 * remove it in Settings. Kept in localStorage (cc-words, a JSON list) and in
 * your account, so every browser you sign in on knows them.
 */

const KEY = "cc-words";
/** Plenty for a person's vocabulary; keeps the setting small. */
const MAX_WORDS = 1000;
const MAX_LENGTH = 40;

let cache: string[] | null = null;
let version = 0;
const listeners = new Set<() => void>();

/** One word as it is kept: trimmed, straight apostrophe, lowercase for matching. */
export function cleanWord(word: string): string {
  return word.trim().replace(/[’‘]/g, "'").toLowerCase().slice(0, MAX_LENGTH);
}

function read(): string[] {
  if (cache) return cache;
  let list: unknown = [];
  try {
    list = JSON.parse(localStorage.getItem(KEY) ?? "[]");
  } catch {
    list = [];
  }
  cache = Array.isArray(list) ? [...new Set(list.filter((w): w is string => typeof w === "string").map(cleanWord).filter(Boolean))].slice(0, MAX_WORDS) : [];
  return cache;
}

function write(list: string[]): void {
  cache = list;
  try {
    localStorage.setItem(KEY, JSON.stringify(list));
  } catch {
    // Storage is off or full: kept for this visit.
  }
  prefsTouched();
  changed();
}

function changed(): void {
  version++;
  listeners.forEach((fn) => fn());
}

/** Your words, in the order you added them. Empty on the server. */
export function myWords(): string[] {
  if (typeof window === "undefined") return [];
  return read();
}

export function isMyWord(word: string): boolean {
  return myWords().includes(cleanWord(word));
}

export function addMyWord(word: string): void {
  const w = cleanWord(word);
  if (!w || typeof window === "undefined" || read().includes(w)) return;
  write([...read(), w].slice(-MAX_WORDS));
}

export function removeMyWord(word: string): void {
  const w = cleanWord(word);
  if (typeof window === "undefined" || !read().includes(w)) return;
  write(read().filter((x) => x !== w));
}

let watching = false;

function subscribe(fn: () => void): () => void {
  if (!watching && typeof window !== "undefined") {
    watching = true;
    // Another tab, or your account's copy arriving (lib/prefsSync).
    const reload = () => {
      cache = null;
      changed();
    };
    window.addEventListener("storage", (event) => {
      if (event.key === KEY || event.key === null) reload();
    });
    window.addEventListener(KEY, reload);
  }
  listeners.add(fn);
  return () => listeners.delete(fn);
}

/** Re-renders when your words change; returns a version number. */
export function useMyWordsVersion(): number {
  return useSyncExternalStore(
    subscribe,
    () => version,
    () => 0,
  );
}

const NONE: string[] = [];

/** Your words, re-rendering when they change. Empty on the server and in the first paint. */
export function useMyWords(): string[] {
  return useSyncExternalStore(subscribe, read, () => NONE);
}

/** For tests: forget the cached list. */
export function resetMyWords(): void {
  cache = null;
  changed();
}
