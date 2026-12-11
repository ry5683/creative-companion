"use client";

import { useEffect, useState } from "react";
import { onCompanionSay, shownMode } from "@/lib/companion/store";
import { Named } from "../Named";

/**
 * What the companion says in Calm and Quiet: a short line in a bubble just
 * above the voice bar, its tail pointing down at him. Read out to screen
 * readers too. In Lively he says it in the bubble beside him instead.
 */
export function CompanionSay() {
  const [line, setLine] = useState<{ text: string; key: number } | null>(null);
  const [on, setOn] = useState(false);

  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const off = onCompanionSay((text, ms) => {
      if (shownMode() === "lively") return;
      setLine((current) => ({ text, key: (current?.key ?? 0) + 1 }));
      setOn(true);
      clearTimeout(timer);
      timer = setTimeout(() => setOn(false), ms);
    });
    return () => {
      off();
      clearTimeout(timer);
    };
  }, []);

  return (
    <div className="cc-say pointer-events-none absolute bottom-[calc(100%+8px)] left-1.5" data-on={on ? "" : undefined}>
      <span role="status" aria-live="polite" className="cc-say-line">
        {line ? <Named text={line.text} youOnly /> : ""}
      </span>
      <svg className="cc-say-tail" viewBox="0 0 22 14" aria-hidden>
        <path className="cc-say-fill" d="M1 0Q8 6 4 14Q13 7 21 0Z" />
        <path className="cc-say-edge" d="M1 0Q8 6 4 14Q13 7 21 0" />
      </svg>
    </div>
  );
}
