/**
 * When the app is updated while it's open (every merge deploys a new
 * version), the open page can ask for a piece of the old version's code that
 * the site no longer has. Without help that leaves a blank white screen. The
 * error screens (app/error.tsx, app/global-error.tsx) spot that case and load
 * the new version once, quietly; any other error gets a calm "Try again".
 */

/** Errors that mean "this page is from an older version of the app". */
const STALE = [/ChunkLoadError/i, /Loading (CSS )?chunk [\w-]+ failed/i, /Failed to fetch dynamically imported module/i, /Importing a module script failed/i, /error loading dynamically imported module/i];

export function isStaleBuildError(error: unknown): boolean {
  if (!error || typeof error !== "object") return false;
  const { name, message } = error as { name?: unknown; message?: unknown };
  const text = `${typeof name === "string" ? name : ""} ${typeof message === "string" ? message : ""}`;
  return STALE.some((pattern) => pattern.test(text));
}

const KEY = "cc-stale-reload";
/** One automatic reload per this long, so a real outage never loops. */
export const STALE_RELOAD_GAP_MS = 60_000;

type Store = Pick<Storage, "getItem" | "setItem"> | null;

/** False when it already reloaded in the last minute (then the error screen stays). */
export function canReloadForNewVersion(now = Date.now(), storage: Store = safeSession()): boolean {
  return now - (Number(storage?.getItem(KEY)) || 0) >= STALE_RELOAD_GAP_MS;
}

/**
 * Loads the newest version of the page, unless it already did so in the last
 * minute. Returns false when it didn't.
 */
export function reloadForNewVersion(now = Date.now(), storage: Store = safeSession()): boolean {
  if (!canReloadForNewVersion(now, storage)) return false;
  try {
    storage?.setItem(KEY, String(now));
  } catch {
    // Without storage it still reloads; the gap just isn't remembered.
  }
  window.location.reload();
  return true;
}

function safeSession(): Storage | null {
  if (typeof window === "undefined") return null;
  try {
    return window.sessionStorage;
  } catch {
    return null;
  }
}
