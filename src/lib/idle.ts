/**
 * Signing out after a while without activity (hosted only), so a browser
 * left open and signed in does not stay that way. Shared by the server,
 * which enforces it, and the page, which warns first.
 *
 * Activity is anything the photographer does on the page, and news arriving
 * from Lightroom or Resolve while they edit there. Background checks the
 * page makes on its own do not count.
 */

/** Signed out after this long without activity. */
export const IDLE_MS = 2 * 60 * 60 * 1000;
/** How long before that the page warns, with a way to stay signed in. */
export const WARN_MS = 60 * 1000;
/** How often, at most, the page tells the server about activity. */
export const HEARTBEAT_MS = 2 * 60 * 1000;
/**
 * The server waits a little longer than the page, since it hears about
 * activity a couple of minutes late at most. The page signs out on time.
 */
export const SERVER_IDLE_MS = IDLE_MS + 5 * 60 * 1000;
/** The server rewrites its activity time at most this often. */
export const REFRESH_MS = 60 * 1000;

/** Cookie holding the time of the last activity the server heard about. */
export const ACTIVITY_COOKIE = "cc-active-at";
/** Sent with requests the page makes on its own, which are not activity. */
export const BACKGROUND_HEADER = "x-cc-background";
/** A window event the page fires for activity it learns about another way (Lightroom, Resolve). */
export const ACTIVITY_EVENT = "cc-activity";

export function parseActiveAt(value: string | undefined): number | null {
  if (!value || !/^\d{13}$/.test(value)) return null;
  return Number(value);
}

export function isIdle(lastActive: number | null, now = Date.now(), limit = SERVER_IDLE_MS): boolean {
  return lastActive !== null && now - lastActive > limit;
}

/** Tells the idle timer the photographer is busy, when it can't see it (edits arriving from Lightroom). */
export function reportActivity(): void {
  window.dispatchEvent(new Event(ACTIVITY_EVENT));
}
