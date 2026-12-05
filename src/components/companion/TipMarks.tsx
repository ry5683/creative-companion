"use client";

import { createContext, useContext, type ReactNode } from "react";

/** The exact words the companion flagged in the draft on screen. */
export type TipMark = { id: string; text: string };

export const TipMarksContext = createContext<TipMark[]>([]);

/** The selector for a flagged word, for the spotlight and for him to fly beside. */
export function tipMarkSelector(id: string): string {
  return `[data-tip-mark="${id.replace(/["\\]/g, "\\$&")}"]`;
}

/**
 * Text with the flagged words wrapped (first place each appears), so they
 * get a wavy underline and the spotlight can sit right on them.
 */
export function Marked({ text }: { text: string }) {
  const marks = useContext(TipMarksContext);
  if (!marks.length || !text) return <>{text}</>;
  const spans: { at: number; end: number; id: string }[] = [];
  for (const mark of marks) {
    const at = text.indexOf(mark.text);
    if (at < 0) continue;
    const end = at + mark.text.length;
    if (spans.some((s) => at < s.end && end > s.at)) continue;
    spans.push({ at, end, id: mark.id });
  }
  if (!spans.length) return <>{text}</>;
  spans.sort((a, b) => a.at - b.at);
  const out: ReactNode[] = [];
  let from = 0;
  for (const s of spans) {
    if (s.at > from) out.push(text.slice(from, s.at));
    out.push(
      <mark key={s.id} data-tip-mark={s.id}>
        {text.slice(s.at, s.end)}
      </mark>,
    );
    from = s.end;
  }
  if (from < text.length) out.push(text.slice(from));
  return <>{out}</>;
}
