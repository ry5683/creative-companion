"use client";

import { ViewTransition, useEffect, useRef, useState, type ReactNode } from "react";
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
 */
const MOTION = { "nav-forward": "nav-forward", "nav-back": "nav-back", default: "page-fade" };

export function PageMotion({ children }: { children: ReactNode }) {
  return (
    <ViewTransition enter={MOTION} exit={MOTION} default="none">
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

/** Transition types for links: forward into something, back out of it. */
export const FORWARD = ["nav-forward"];
export const BACK = ["nav-back"];
