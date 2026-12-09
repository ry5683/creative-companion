"use client";

import { useEffect, useLayoutEffect, useState, type ReactNode } from "react";
import { LESS_FADE_MS, reduceMotion } from "@/lib/access";

/** How long the old content takes to leave: --vt-out in globals.css, or --step-out for a page turn. */
const LEAVE_MS = 140;
const TURN_LEAVE_MS = 260;

/** "next" when moving to a later place in a row, "back" to an earlier one, else "" (a plain fade). */
function direction(from: number | undefined, to: number | undefined): "next" | "back" | "" {
  if (from === undefined || to === undefined || from === to) return "";
  return to > from ? "next" : "back";
}

/**
 * Swaps one piece of content for another (a draft for the next draft, one
 * platform's preview for another) the way screens change: the old one fades
 * out, and only once it's gone does the new one fade and slide in.
 *
 * It's done with plain CSS animations, not a view transition, on purpose.
 * A view transition pictures the whole piece, and content taller than the
 * screen makes a picture too big for iPhone Safari, which then leaves the old
 * content sitting under the new one (Ryan's recording, Dec 9).
 *
 * `id` names what's showing; a new id starts a swap. `order` (optional) says
 * where it sits in a row, so moving to a later one slides in from the right
 * and an earlier one from the left. `turn` swipes the whole width instead,
 * like turning a page (the setup's steps). `onArrive` runs once new content
 * is on show. Less motion swaps at once.
 */
export function PaneSwap({
  id,
  order,
  turn = false,
  onArrive,
  className,
  children,
}: {
  id: string;
  order?: number;
  turn?: boolean;
  onArrive?: () => void;
  className?: string;
  children: ReactNode;
}) {
  const [shown, setShown] = useState({ id, order, children, swapped: false, dir: "" as ReturnType<typeof direction> });
  const leaving = shown.id !== id;
  // While nothing is leaving, the content on show follows its latest props.
  if (!leaving && shown.children !== children) setShown({ ...shown, children });

  useEffect(() => {
    if (!leaving) return;
    const dir = direction(shown.order, order);
    const timer = setTimeout(() => setShown({ id, order, children, swapped: true, dir }), reduceMotion() ? LESS_FADE_MS : turn ? TURN_LEAVE_MS : LEAVE_MS);
    return () => clearTimeout(timer);
    // Only a new id starts a swap; anything newer than these children follows on the next render.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id, leaving]);

  // After a swap lands, before it's painted: whatever has to wait for the new content (a heading taking focus, a scroll).
  useLayoutEffect(() => {
    if (shown.swapped) onArrive?.();
    // Once per swap.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [shown.id]);

  const dir = leaving ? direction(shown.order, order) : shown.dir;
  return (
    <div
      key={shown.id}
      className={`${className ?? ""} ${turn ? "cc-turn" : ""} ${leaving ? "cc-swap-leave" : shown.swapped ? "cc-swap-arrive" : ""}`}
      data-dir={dir || undefined}
      aria-busy={leaving || undefined}
    >
      {shown.children}
    </div>
  );
}
