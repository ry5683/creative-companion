import { ViewTransition, type ReactNode } from "react";

/**
 * Moving between screens. Going deeper (a shoot from the list, brand voice
 * or learning from your menu) slides forward; "← Shoots" slides back. Any
 * other change of page (the browser's back button, a redirect) crossfades,
 * so a screen never snaps. The top bar stays still (see globals.css).
 */
export function PageMotion({ children }: { children: ReactNode }) {
  return (
    <ViewTransition
      enter={{ "nav-forward": "nav-forward", "nav-back": "nav-back", default: "page-fade" }}
      exit={{ "nav-forward": "nav-forward", "nav-back": "nav-back", default: "page-fade" }}
      default="none"
    >
      {children}
    </ViewTransition>
  );
}

/** Transition types for links: forward into something, back out of it. */
export const FORWARD = ["nav-forward"];
export const BACK = ["nav-back"];
