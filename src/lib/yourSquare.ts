"use client";

import { useSyncExternalStore } from "react";

/**
 * What your square in the bar is showing right now.
 *
 * Your square is a quiet status light (Dec 9, Ryan): it never travels and
 * never makes you wait. It only shows things that are yours, right where it
 * sits in the bar (components/YourSquareStatus.tsx draws them):
 *
 * - photos you're adding fill it from the bottom, then a check
 * - your changes being saved: a check flashes on it
 *
 * Anything in the app reports here; nothing here starts work of its own.
 * (Whether something waits for your yes and whether you're offline are
 * read by YourSquareStatus itself.)
 */

export interface SquareState {
  /** Photos being added right now: how many are in, of how many. */
  adding: { done: number; total: number } | null;
  /** When the last batch of photos finished (ms), for the check. 0 = never. */
  addedAt: number;
  /** When your last change was saved (ms), for the check. 0 = never. */
  savedAt: number;
}

const START: SquareState = { adding: null, addedAt: 0, savedAt: 0 };
let state: SquareState = START;
const listeners = new Set<() => void>();

function set(next: Partial<SquareState>): void {
  state = { ...state, ...next };
  for (const listener of listeners) listener();
}

/** Photos are being added: `done` of `total` are in so far. */
export function squareAdding(done: number, total: number): void {
  if (total <= 0) return;
  set({ adding: { done: Math.min(done, total), total } });
}

/** The photos being added are all in (or it stopped). Shows the check only if at least one went in. */
export function squareAdded(): void {
  const went = (state.adding?.done ?? 0) > 0;
  set({ adding: null, addedAt: went ? Date.now() : state.addedAt });
}

/** A change of yours was saved. */
export function squareSaved(): void {
  set({ savedAt: Date.now() });
}

/** What it's showing right now, outside React. */
export function squareSnapshot(): SquareState {
  return state;
}

/** For tests: back to nothing showing. */
export function resetSquare(): void {
  set(START);
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** What your square is showing, live. */
export function useYourSquare(): SquareState {
  return useSyncExternalStore(subscribe, () => state, () => START);
}
