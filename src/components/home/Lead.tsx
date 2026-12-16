"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import type { HisState } from "@/lib/newHome";

/**
 * Companion's one spot (Ryan, 15 Dec: "He leads, from one spot"): his face,
 * one short line, and his buttons. On a wide screen it is a strip across the
 * top of the page. On a phone his face sits left of the buttons just above
 * the menu, and his line pops up above it each time it changes, then folds
 * back into his face after a few seconds (Ryan's option C, 16 Dec); a tap on
 * his face brings it back.
 */

export interface LeadButton {
  key: string;
  label: string;
  onClick: () => void;
  primary?: boolean;
  disabled?: boolean;
}

/** How long his line stays up on a phone before it folds away. */
const SHOW_MS = 4000;
const TAPPED_MS = 6000;

export function Lead({
  face,
  line,
  extra,
  buttons,
  form,
  stay,
}: {
  face: { state: HisState; poked?: number; count?: number; onPoke: () => void };
  line: string;
  /** A small link after his line ("Every time"). */
  extra?: ReactNode;
  buttons: LeadButton[];
  /** Replaces the buttons: the box for your own words. */
  form?: ReactNode;
  /** Keep his line up on a phone (a question waiting, or nothing to press). */
  stay?: boolean;
}) {
  // The line that has folded away, and whether a tap brought it back.
  const [folded, setFolded] = useState<string | null>(null);
  const [tapped, setTapped] = useState(false);
  const timer = useRef(0);
  // Each new line pops up, then folds away.
  useEffect(() => {
    const t = window.setTimeout(() => setFolded(line), SHOW_MS);
    return () => clearTimeout(t);
  }, [line]);
  const up = folded !== line || tapped || stay || buttons.length === 0;

  return (
    <section className="nh-lead" aria-label="Your companion" data-up={up ? "" : undefined}>
      <button
        type="button"
        className="nh-him"
        data-state={face.state}
        data-poked={face.poked === undefined ? undefined : face.poked % 2 ? "b" : "a"}
        aria-label={`Your companion. ${up ? "Tap him to hear from him." : "Tap him to see what he said."}`}
        onClick={() => {
          face.onPoke();
          setTapped(true);
          clearTimeout(timer.current);
          timer.current = window.setTimeout(() => setTapped(false), TAPPED_MS);
        }}
      >
        <span className="nh-him-body">
          <span className="nh-him-light" />
          <span className="nh-him-eyes">
            {[0, 1].map((n) => (
              <span key={n} className="nh-him-eye">
                <i />
                <u />
              </span>
            ))}
          </span>
        </span>
        {!!face.count && face.state !== "pleased" && <span className="nh-him-badge" aria-hidden>{face.count}</span>}
      </button>
      <p className="nh-leadline" aria-live="polite">
        <span key={line} className="nh-says">{line}</span>
        {extra}
      </p>
      <div className="nh-leadacts" data-many={buttons.length > 2 ? "" : undefined}>
        {form ??
          buttons.map((b) => (
            <button key={b.key} type="button" className={b.primary ? "nh-primary" : "nh-quiet"} disabled={b.disabled} onClick={b.onClick}>
              {b.label}
            </button>
          ))}
      </div>
    </section>
  );
}

/** His face on its own, for the top of a pop-up. */
export function Face({ size = 40 }: { size?: number }) {
  return (
    <span className="nh-him nh-face" data-state="ready" aria-hidden style={{ fontSize: size }}>
      <span className="nh-him-body">
        <span className="nh-him-light" />
        <span className="nh-him-eyes">
          {[0, 1].map((n) => (
            <span key={n} className="nh-him-eye">
              <i />
              <u />
            </span>
          ))}
        </span>
      </span>
    </span>
  );
}
