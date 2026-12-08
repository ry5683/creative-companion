"use client";

import { useEffect, useState } from "react";

/** Sent by LandingCompanion when he says a part's line in Calm or Quiet: { id, title, text }. */
export const LINE_EVENT = "cc-lp-line";

export type PerchLine = { id: string; title: string; text: string };

/**
 * His own space before a part of the landing page: an empty band, kept
 * clear of the page's words, where he and his speech bubble go when he
 * talks about that part (Lively). The small mark at its left edge is the
 * spot he's told to hover beside (data-stop, see LandingCompanion STOPS),
 * so he and the bubble land inside the band, never over the page's words.
 *
 * In Calm and Quiet (or with less motion) he doesn't fly: the line shows
 * right here in the band instead, and stays.
 */
export function Perch({ id, tall = false }: { id: string; tall?: boolean }) {
  const [line, setLine] = useState<PerchLine | null>(null);
  useEffect(() => {
    const onLine = (event: Event) => {
      const said = (event as CustomEvent<PerchLine>).detail;
      if (said?.id === id) setLine(said);
    };
    addEventListener(LINE_EVENT, onLine);
    return () => removeEventListener(LINE_EVENT, onLine);
  }, [id]);
  return (
    <div className="cc-lp-perch" data-tall={tall ? "" : undefined}>
      <i className="cc-lp-perch-spot" data-stop={id} aria-hidden />
      <p className="cc-lp-perch-line" role="status" data-on={line ? "" : undefined}>
        {line && (
          <>
            <span className="cc-lp-perch-mark" aria-hidden />
            <span>
              <b>{line.title}</b> {line.text}
            </span>
          </>
        )}
      </p>
    </div>
  );
}
