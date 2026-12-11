/**
 * He stretches into what he's doing (the Tour look, "Full"): while he
 * rewrites a draft he becomes a progress bar above your bar, and when you
 * approve one he becomes a short "Approved · Undo" toast. Both ride on the
 * tip box (lively.ts stepBox), so they open, close and land the same way.
 * Only in Lively (in Calm and Quiet the page's own words say it). With
 * "How much they stretch" below Full, or Less motion, the box fades in
 * instead (lib/access stretchesFor).
 */
import { shownMode } from "./store";
import { openTip, setTips, showTip, type Tip } from "./tips";

const SOURCE = "status";
let closer: ReturnType<typeof setTimeout> | undefined;

function allowed(): boolean {
  return typeof window !== "undefined" && shownMode() === "lively";
}

function show(tip: Tip, closeAfterMs?: number) {
  clearTimeout(closer);
  // Showing already: the same box changes its words. Otherwise it opens now, even over a tip (which waits on his badge).
  if (openTip()?.source === SOURCE) setTips(SOURCE, [tip]);
  else showTip(SOURCE, tip);
  if (closeAfterMs) closeLater(closeAfterMs);
}

/** Puts it away `ms` after it can be read: the clock starts once he has become the box, not while he's still on his way. */
function closeLater(ms: number) {
  const shown = () => !!document.querySelector(".cc-bubble[data-on]");
  const wait = () => {
    closer = shown() ? setTimeout(endStatus, ms) : setTimeout(wait, 250);
  };
  wait();
}

/** He's working on something: a progress bar with what he's doing. Returns a function for when it's done. */
export function startWork(doing: string): (done: string | null) => void {
  if (!allowed()) return () => {};
  const id = `work-${Date.now()}`;
  show({ id, title: doing, actions: [], only: true, status: { progress: "running" } });
  return (done) => {
    if (openTip()?.tip.id !== id) return;
    if (done === null) return endStatus();
    // Same tip, so the box stays and only its words and bar change.
    show({ id, title: done, actions: [], only: true, status: { progress: "done" } }, 2200);
  };
}

/** A short toast for something just done, with one way back (Undo). */
export function toast(said: string, undo?: () => void): void {
  if (!allowed()) return;
  show(
    {
      id: `toast-${Date.now()}`,
      title: said,
      only: true,
      status: { small: true },
      actions: undo
        ? [
            {
              label: "Undo",
              notFix: true,
              primary: true,
              run: () => {
                endStatus();
                undo();
              },
            },
          ]
        : [],
    },
    2800,
  );
}

/** Puts whatever he's showing away (the box shrinks back into him). */
export function endStatus(): void {
  clearTimeout(closer);
  setTips(SOURCE, []);
}
