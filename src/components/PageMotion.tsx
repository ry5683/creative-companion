"use client";

import { ViewTransition, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { usePathname } from "next/navigation";
import { whenPageSettles } from "@/lib/pageSettle";

/**
 * Moving between screens. The old screen always leaves completely before the
 * new one shows (Ryan, Dec 7-8): it fades out, then the new screen fades and
 * slides in. Going deeper (a shoot from the list) slides forward; "← Home"
 * slides back; any other change (the browser's back button, a redirect)
 * just fades. The top bar, the voice bar and the companion stay still (see
 * globals.css).
 *
 * The new screen also waits, invisible, until it has its data and the
 * pictures in view (lib/pageSettle.ts), so it arrives whole instead of
 * "Loading…" first and then piece by piece. In browsers without view
 * transitions the old screen goes at once and the new one still fades in.
 *
 * The screens leave and arrive as the window's own picture (the root of the
 * view transition), never as a picture of the whole page: a long page made a
 * picture too big for iPhone Safari, which then left the old screen sitting
 * under the new one until the change ended (Ryan's recording, Dec 9). So the
 * page itself is never named ("none"); the new screen marks the change on
 * <html> (data-cc-page-change) and globals.css fades the window's picture.
 */
export function PageMotion({ children }: { children: ReactNode }) {
  return (
    <ViewTransition enter="none" exit="none" default="none">
      <PageReveal>{children}</PageReveal>
    </ViewTransition>
  );
}

/**
 * For screens with an id in the address (a shoot, a number, a post): going
 * from one to another of the same kind is a new screen too, not the old one
 * changing in place. Must sit inside a <Suspense> (it reads the address).
 */
export function SameKindPageMotion({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  return <PageMotion key={pathname}>{children}</PageMotion>;
}

/** The first screen of a visit comes painted from the server: it's never hidden. */
let shownOnce = false;

function PageReveal({ children }: { children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  const [waiting, setWaiting] = useState(() => typeof window !== "undefined" && shownOnce);
  // Before the browser takes the new screen's picture, so the change animates as a page change.
  useLayoutEffect(() => {
    if (waiting) markPageChange();
    // Only when the screen arrives.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  useEffect(() => {
    shownOnce = true;
    if (!waiting || !ref.current) return;
    return whenPageSettles(ref.current, () => setWaiting(false));
    // Only when the screen arrives: it waits once.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  return (
    <div ref={ref} className="cc-page" data-waiting={waiting ? "" : undefined}>
      {children}
    </div>
  );
}

/** Longer than any page change takes (--vt-out + --vt-in), for browsers that can't say when it ends. */
const PAGE_CHANGE_MS = 600;

/** Marks <html> while a page change plays, so globals.css animates the window's picture as one. */
function markPageChange() {
  const html = document.documentElement;
  html.setAttribute("data-cc-page-change", "");
  const clear = () => html.removeAttribute("data-cc-page-change");
  const running = (document as Document & { activeViewTransition?: { finished: Promise<void> } | null }).activeViewTransition;
  if (running) running.finished.then(clear, clear);
  else setTimeout(clear, PAGE_CHANGE_MS);
}

/** Transition types for links: forward into something, back out of it. */
export const FORWARD = ["nav-forward"];
export const BACK = ["nav-back"];
