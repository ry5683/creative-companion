"use client";

import { useEffect, useRef, useState } from "react";
import { CompanionMark } from "@/components/icons";

/**
 * The mark by the early-access form. When it scrolls into view the two
 * squares come together and the idea pops, the app's opening moment
 * (globals.css .cc-mark-*). With less motion that's already switched off.
 */
export function DrawMark({ className }: { className?: string }) {
  const ref = useRef<HTMLSpanElement>(null);
  const [seen, setSeen] = useState(false);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const io = new IntersectionObserver(
      ([e]) => {
        if (!e?.isIntersecting) return;
        setSeen(true);
        io.disconnect();
      },
      { threshold: 0.6 },
    );
    io.observe(el);
    return () => io.disconnect();
  }, []);
  return (
    <span ref={ref} className="cc-lp-drawmark">
      <CompanionMark key={seen ? "drawn" : "still"} className={className} draw={seen} />
    </span>
  );
}
