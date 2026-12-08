/**
 * Knowing when a new screen is ready to be shown.
 *
 * Most screens fetch their data after they mount, so for a moment they hold
 * only "Loading…" and empty boxes, then fill in piece by piece. Ryan's rule
 * (Dec 7-8): the old screen leaves first, then the new one arrives whole.
 * PageMotion keeps a new screen invisible until `whenPageSettles` says it's
 * ready: its requests have come back and the pictures in view have loaded,
 * or MAX_WAIT_MS has passed, whichever is first. Never before MIN_WAIT_MS,
 * the time the old screen takes to fade out (--vt-out in globals.css).
 */

export const MIN_WAIT_MS = 140;
export const MAX_WAIT_MS = 900;

let inFlight = 0;
let installed = false;

function isAppData(input: RequestInfo | URL): boolean {
  const href = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
  try {
    const url = new URL(href, window.location.href);
    return url.origin === window.location.origin && url.pathname.startsWith("/api/");
  } catch {
    return false;
  }
}

/** Count the app's requests that are still on their way (once, in the browser). */
function watchRequests() {
  if (installed || typeof window === "undefined") return;
  installed = true;
  const original = window.fetch.bind(window);
  window.fetch = (...args: Parameters<typeof fetch>) => {
    // Only the app's own data (/api/...). Next's page prefetches start as a
    // new screen mounts and say nothing about whether it's ready.
    if (!isAppData(args[0])) return original(...args);
    inFlight += 1;
    let counted = true;
    const done = () => {
      if (!counted) return;
      counted = false;
      inFlight -= 1;
    };
    // A request that hangs (a long upload, a stream) stops counting after the longest wait anyway.
    const giveUp = window.setTimeout(done, MAX_WAIT_MS);
    return original(...args).finally(() => {
      window.clearTimeout(giveUp);
      done();
    });
  };
}
watchRequests();

/** Pictures inside `root` that are on screen and still loading. */
function picturesLoading(root: HTMLElement): boolean {
  const height = window.innerHeight;
  for (const img of root.querySelectorAll("img")) {
    if (img.complete) continue;
    const box = img.getBoundingClientRect();
    if (box.bottom > 0 && box.top < height && box.width > 0) return true;
  }
  return false;
}

/**
 * Calls `ready` once the screen in `root` has settled (see above). Returns a
 * function that cancels the wait, for when the screen goes away first.
 */
export function whenPageSettles(root: HTMLElement, ready: () => void): () => void {
  watchRequests();
  const start = performance.now();
  let calmFrames = 0;
  let frame = 0;
  const check = () => {
    const waited = performance.now() - start;
    if (waited >= MAX_WAIT_MS) return ready();
    // Two quiet frames in a row: a request that just came back gets to draw its result first.
    calmFrames = inFlight === 0 && !picturesLoading(root) ? calmFrames + 1 : 0;
    if (waited >= MIN_WAIT_MS && calmFrames >= 2) return ready();
    frame = requestAnimationFrame(check);
  };
  frame = requestAnimationFrame(check);
  return () => cancelAnimationFrame(frame);
}
