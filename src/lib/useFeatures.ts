"use client";

import { useEffect, useSyncExternalStore } from "react";
import { BACKGROUND_HEADER } from "./idle";
import type { ReadyFeature } from "./readiness";

/**
 * Whether a feature works end to end, in a component (lib/readiness.ts).
 * Asked once a visit (GET /api/features) and shared by every component.
 *
 * Unknown counts as off: while the answer is on its way, and if it can't
 * be had, the feature isn't shown. When it turns out to be on, the part
 * that shows it should arrive with a transition (cc-rise or cc-appear),
 * never in a blink.
 */

let on: ReadonlySet<ReadyFeature> | null = null;
let asked = false;
const listeners = new Set<() => void>();

function load(): void {
  if (asked) return;
  asked = true;
  // A plain fetch, not api(): asked from pages people see signed out too, where a "sign in" answer must not send them to sign in.
  fetch("/api/features", { headers: { [BACKGROUND_HEADER]: "1" } })
    .then((response) => (response.ok ? (response.json() as Promise<{ on: ReadyFeature[] }>) : Promise.reject(new Error(String(response.status)))))
    .then((r) => {
      on = new Set(r.on);
      listeners.forEach((fn) => fn());
    })
    .catch(() => {
      // Signed out or offline: everything waiting on setup stays hidden. Asked again on the next visit.
      asked = false;
    });
}

const subscribe = (fn: () => void) => {
  listeners.add(fn);
  return () => listeners.delete(fn);
};

/** True once the server says the feature works; false while unknown or off. */
export function useFeature(id: ReadyFeature): boolean {
  const set = useSyncExternalStore(
    subscribe,
    () => on,
    () => null,
  );
  useEffect(load, []);
  return set?.has(id) ?? false;
}

/** All the features that are on, for lists that filter several (the Plan page's lines). Empty while unknown. */
export function useFeatureSet(): ReadonlySet<ReadyFeature> {
  const set = useSyncExternalStore(
    subscribe,
    () => on,
    () => null,
  );
  useEffect(load, []);
  return set ?? EMPTY;
}

const EMPTY: ReadonlySet<ReadyFeature> = new Set();

/** Outside a component (the voice agent): whether a feature is on, as far as this visit knows. False while unknown. */
export function featureOnNow(id: ReadyFeature): boolean {
  load();
  return on?.has(id) ?? false;
}
