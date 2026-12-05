import { useSyncExternalStore } from "react";
import { familyOf, type Check } from "./checks";

/**
 * The suggestions log: everything he suggested on a shoot and what became
 * of it (you used it, Not now, Shoo, undone, used later). Until a draft is
 * approved you can undo a change he made or use one you passed on, and
 * either way tell him to stop suggesting that kind of thing. Ported from
 * the prototype (v26 `SGL`).
 *
 * Kept in this browser (localStorage `cc-sglog`, the last 120 per shoot;
 * `cc-sg-mute` for the families you turned off). Browser only.
 */

export type Outcome = "shown" | "applied" | "notnow" | "shooed" | "undone" | "used" | "learned";

/** The drafts he reads: the post, the blog post and the reel. */
export type LogKind = "carousel" | "blog" | "reel";

export interface Entry {
  /** Unique key. */
  k: string;
  /** When he first brought it up. */
  at: number;
  /** The visit it came from: only this visit's can be undone or used. */
  sess: string;
  kind: LogKind;
  /** The finding's id ("typo:expresso"). */
  id: string;
  /** Its family, for "Stop suggesting this". */
  fam: string;
  say: string;
  text: string;
  out: Outcome;
  /** When the outcome changed. */
  when?: number;
  /** The draft's text before and after his change, for Undo. */
  before?: string;
  after?: string;
}

type Log = Record<string, Entry[]>;

const LOG_KEY = "cc-sglog";
const MUTE_KEY = "cc-sg-mute";
const KEEP = 120;

/** This visit. A reload is a new review. */
export const SESSION = Math.random().toString(36).slice(2, 10);

let log: Log | null = null;
let mutedFams: Record<string, 1> | null = null;
let version = 0;
/** Changes only when a family is turned off or on (what the checks depend on). */
let muteVersion = 0;
const listeners = new Set<() => void>();

function read<T>(key: string, fallback: T): T {
  if (typeof localStorage === "undefined") return fallback;
  try {
    return (JSON.parse(localStorage.getItem(key) ?? "null") as T) ?? fallback;
  } catch {
    return fallback;
  }
}

/** Keys whose last write didn't stick: what's in memory is newer, so keep it. */
const unsaved = new Set<string>();

function write(key: string, value: unknown): void {
  if (typeof localStorage === "undefined") return;
  try {
    localStorage.setItem(key, JSON.stringify(value));
    unsaved.delete(key);
  } catch {
    // Full or blocked: the log is a nicety, but this visit still remembers it.
    unsaved.add(key);
  }
}

function theLog(): Log {
  log ??= read<Log>(LOG_KEY, {});
  return log;
}

function mutes(): Record<string, 1> {
  mutedFams ??= read<Record<string, 1>>(MUTE_KEY, {});
  return mutedFams;
}

/**
 * Before each change, what's stored now: another tab of the app may have
 * logged something or turned a family off since this one last read.
 */
function fresh(): void {
  if (typeof localStorage === "undefined") return;
  if (!unsaved.has(LOG_KEY) || !log) log = read<Log>(LOG_KEY, {});
  if (!unsaved.has(MUTE_KEY) || !mutedFams) mutedFams = read<Record<string, 1>>(MUTE_KEY, {});
}

function changed(): void {
  const all = theLog();
  for (const id of Object.keys(all)) all[id] = all[id].slice(-KEEP);
  write(LOG_KEY, all);
  version++;
  listeners.forEach((fn) => fn());
}

const newKey = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 6);

/**
 * Notes what happened to a finding on a shoot. A finding still waiting
 * this visit is updated in place, so one suggestion is one line.
 */
export function logSuggestion(
  projectId: string,
  kind: LogKind,
  check: Pick<Check, "id" | "say" | "text">,
  out: Outcome,
  change?: { before: string; after: string },
): Entry {
  fresh();
  const all = theLog();
  const list = (all[projectId] ??= []);
  // Only one still waiting is updated: a finding that comes back after you
  // dealt with it (a second "the the") is a new line.
  let entry = list.find((e) => e.sess === SESSION && e.kind === kind && e.id === check.id && e.out === "shown");
  if (entry && out === "shown") return entry;
  if (!entry) {
    entry = { k: newKey(), at: Date.now(), sess: SESSION, kind, id: check.id, fam: familyOf(check.id), say: check.say, text: check.text, out: "shown" };
    list.push(entry);
  }
  if (out !== "shown") {
    entry.out = out;
    entry.when = Date.now();
  }
  if (change) {
    entry.before = change.before;
    entry.after = change.after;
  }
  changed();
  return entry;
}

/** A suggestion's outcome changed from the log (undone, used after all). */
export function updateEntry(projectId: string, k: string, update: Partial<Entry>): void {
  fresh();
  const entry = theLog()[projectId]?.find((e) => e.k === k);
  if (!entry) return;
  Object.assign(entry, update, { when: Date.now() });
  changed();
}

/** Newest first. */
export function entriesFor(projectId: string): Entry[] {
  return [...(theLog()[projectId] ?? [])].reverse();
}

/** "Stop suggesting this": the whole family, on every shoot. */
export function isMuted(fam: string): boolean {
  return !!mutes()[fam];
}

export function setMuted(fam: string, on: boolean): void {
  fresh();
  const all = mutes();
  if (on) all[fam] = 1;
  else delete all[fam];
  write(MUTE_KEY, all);
  version++;
  muteVersion++;
  listeners.forEach((fn) => fn());
}

export function mutedFamilies(): string[] {
  return Object.keys(mutes());
}

let watching = false;

/** Another tab changed the log or the muted families: read them again and re-render. */
function watchOtherTabs(): void {
  if (watching || typeof window === "undefined") return;
  watching = true;
  window.addEventListener("storage", (event) => {
    if (event.key !== LOG_KEY && event.key !== MUTE_KEY && event.key !== null) return;
    fresh();
    version++;
    // This tab may already have read the new mutes, so any mute change counts.
    if (event.key !== LOG_KEY) muteVersion++;
    listeners.forEach((fn) => fn());
  });
}

function subscribe(fn: () => void): () => void {
  watchOtherTabs();
  listeners.add(fn);
  return () => listeners.delete(fn);
}

/** Re-renders when the log or the muted families change; returns a version number. */
export function useSuggestionLog(): number {
  return useSyncExternalStore(
    subscribe,
    () => version,
    () => 0,
  );
}

/** Re-renders only when a family is turned off or on, not on every log write. */
export function useMuteVersion(): number {
  return useSyncExternalStore(
    subscribe,
    () => muteVersion,
    () => 0,
  );
}

/** For tests: forget everything. */
export function resetSuggestions(): void {
  log = {};
  mutedFams = {};
  version++;
}
