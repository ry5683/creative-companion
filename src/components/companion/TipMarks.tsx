"use client";

import { createContext, useContext, type ReactNode } from "react";

/** The exact words the companion flagged in the draft on screen. */
export type TipMark = { id: string; text: string };

export const TipMarksContext = createContext<TipMark[]>([]);

/** The selector for a flagged word, for the spotlight and for him to fly beside. */
export function tipMarkSelector(id: string): string {
  return `[data-tip-mark=${CSS.escape(id)}]`;
}

const LETTER = /[A-Za-z']/;

/** Where `mark` appears as whole words (not inside a longer word), or -1. */
export function findWhole(text: string, mark: string): number {
  for (let at = text.indexOf(mark); at >= 0; at = text.indexOf(mark, at + 1)) {
    const before = at > 0 && LETTER.test(mark[0]) && LETTER.test(text[at - 1]);
    const end = at + mark.length;
    const after = end < text.length && LETTER.test(mark[mark.length - 1]) && LETTER.test(text[end]);
    if (!before && !after) return at;
  }
  return -1;
}

/**
 * Text with the flagged words wrapped (first place each appears as whole
 * words, so "cant" never lights up inside "significant"), so they
 * get a wavy underline and the spotlight can sit right on them.
 */
export function Marked({ text }: { text: string }) {
  const marks = useContext(TipMarksContext);
  if (!marks.length || !text) return <>{text}</>;
  const spans: { at: number; end: number; id: string }[] = [];
  for (const mark of marks) {
    const at = findWhole(text, mark.text);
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
