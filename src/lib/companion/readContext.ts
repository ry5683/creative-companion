import { useEffect, useSyncExternalStore } from "react";
import { PLATFORM_RULES, type Platform } from "../platforms";
import type { Project } from "../types";
import type { CheckContext } from "./checks";
import { currentSpeller, loadSpeller } from "./spell";
import { myWords, useMyWordsVersion } from "./words";

/**
 * What the companion knows when he reads a draft, beyond the words
 * themselves: the dictionary (once it has loaded), your own words, this
 * shoot's names (people, places, the client), and the platforms you post
 * to. Browser only; on the server he reads with none of it.
 */

let platforms: Platform[] | null = null;
let asked = false;
let version = 0;
const listeners = new Set<() => void>();

function changed(): void {
  version++;
  listeners.forEach((fn) => fn());
}

/** The post preview tells him when you change where you post. */
export function notePlatforms(list: Platform[]): void {
  if (platforms && list.length === platforms.length && list.every((p, i) => p === platforms![i])) return;
  platforms = [...list];
  changed();
}

function askPlatforms(): void {
  if (asked || typeof window === "undefined") return;
  asked = true;
  fetch("/api/settings", { cache: "no-store" })
    .then((r) => (r.ok ? (r.json() as Promise<{ settings?: { platforms?: Platform[] } }>) : null))
    .then((r) => {
      // The preview may have said first; it knows best.
      if (!platforms && r?.settings?.platforms?.length) notePlatforms(r.settings.platforms);
    })
    .catch(() => {
      asked = false;
    });
}

/** Words of this shoot that are names: the shoot's own name, the people in it, and its details (client, place). */
export function shootWords(project: Project): string[] {
  const out = [project.name, ...(project.details ?? []).map((d) => d.value), ...Object.values(project.namedPeople ?? {}).flat()];
  return out.flatMap((s) => (s ?? "").match(/[\p{L}\p{M}'’]+/gu) ?? []).map((w) => w.toLowerCase().replace(/’/g, "'"));
}

/** Everything he reads a draft of this shoot with, right now. */
export function readContext(project: Project | null): CheckContext {
  const known = new Set([...myWords(), ...(project ? shootWords(project) : [])]);
  const rules = (platforms ?? []).map((p) => PLATFORM_RULES[p]).filter(Boolean);
  const strictest = rules.length ? rules.reduce((a, b) => (b.limit < a.limit ? b : a)) : null;
  return {
    speller: currentSpeller(),
    known,
    limit: strictest ? { name: strictest.name, chars: strictest.limit } : undefined,
  };
}

function subscribe(fn: () => void): () => void {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

/**
 * Loads the dictionary and your platforms, and re-renders when either
 * arrives or your words change. Returns a number that changes with them.
 */
export function useReadContext(): string {
  useEffect(() => {
    askPlatforms();
    if (!currentSpeller()) void loadSpeller().then((s) => s && changed());
  }, []);
  const words = useMyWordsVersion();
  const own = useSyncExternalStore(
    subscribe,
    () => version,
    () => 0,
  );
  return `${own}:${words}`;
}
