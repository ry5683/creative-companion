/**
 * Loading something a moment before it's needed, so a part of a page can
 * arrive complete instead of showing "Loading…" and filling in after.
 *
 * The setup uses this: before it slides to a step whose parts ask the server
 * for something, it starts that load (warmUp), waits for it for a short
 * while, then slides. The part reads the answer synchronously when it
 * mounts (warmed) and skips its own request. An answer is reused for a
 * minute only, so a page opened later still asks again.
 */

const FRESH_MS = 60_000;

type Entry = { at: number; promise: Promise<unknown>; value?: { v: unknown } };
const entries = new Map<string, Entry>();

/** Starts loading `key` with `load`, or returns the load already under way or just finished. */
export function warmUp<T>(key: string, load: () => Promise<T>): Promise<T> {
  const old = entries.get(key);
  if (old && Date.now() - old.at < FRESH_MS) return old.promise as Promise<T>;
  const entry: Entry = { at: Date.now(), promise: Promise.resolve() };
  entry.promise = load().then(
    (v) => {
      entry.value = { v };
      return v;
    },
    (error) => {
      entries.delete(key);
      throw error;
    },
  );
  entries.set(key, entry);
  return entry.promise as Promise<T>;
}

/** The answer for `key` if it's loaded and still fresh, otherwise undefined. */
export function warmed<T>(key: string): T | undefined {
  const entry = entries.get(key);
  if (!entry?.value || Date.now() - entry.at >= FRESH_MS) return undefined;
  return entry.value.v as T;
}

/** Drops what was loaded for `key`, for an answer that has gone out of date. */
export function forget(key: string): void {
  entries.delete(key);
}

/** Waits for all of `loads`, but never longer than `ms`. */
export function settleWithin(loads: Promise<unknown>[], ms: number): Promise<void> {
  return Promise.race([Promise.allSettled(loads).then(() => undefined), new Promise<void>((done) => setTimeout(done, ms))]);
}
