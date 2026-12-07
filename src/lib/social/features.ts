/**
 * What a post is like, in a few plain measures: when it went out (in the
 * person's own day), how long it is, how it opens, how many photos and
 * hashtags it has. Saved with each post so its results can later be read
 * against them (lib/social/results.ts). Pure.
 */
import type { PostFeatures } from "./store";

/** How the first line opens. */
export type Opening = "question" | "number" | "quote" | "short" | "statement";

export const OPENING_WORDS: Record<Opening, string> = {
  question: "a question",
  number: "a number or list",
  quote: "a quote",
  short: "a short, punchy line",
  statement: "a plain statement",
};

const EMOJI = /\p{Extended_Pictographic}/gu;

export function openingOf(text: string): Opening {
  const first = text.trim().split(/\n/)[0]?.trim() ?? "";
  const sentence = first.split(/(?<=[.!?])\s/)[0] ?? first;
  if (/\?\s*$/.test(sentence) || /\?/.test(first.slice(0, 120))) return "question";
  if (/^["“'‘]/.test(first)) return "quote";
  if (/^\d/.test(first)) return "number";
  if (sentence.replace(EMOJI, "").trim().length <= 40) return "short";
  return "statement";
}

/**
 * The measures for one post going out at `publishAt`. `tz` is how many
 * minutes the person's clock is behind UTC (the browser's
 * getTimezoneOffset()), so 6 PM means 6 PM where they are.
 */
export function featuresOf(text: string, photos: number, publishAt: string, tz: number): PostFeatures {
  const local = new Date(Date.parse(publishAt) - tz * 60_000);
  return {
    hour: local.getUTCHours(),
    weekday: local.getUTCDay(),
    chars: [...text.trim()].length,
    hashtags: (text.match(/(^|\s)#[\p{L}\p{N}_]+/gu) ?? []).length,
    photos,
    opening: openingOf(text),
    emoji: (text.match(EMOJI) ?? []).length,
    tz,
  };
}

/** Reads the browser's time-zone offset from a request, or 0. Kept within real offsets. */
export function readTz(value: unknown): number {
  const n = Number(value);
  return Number.isFinite(n) && Math.abs(n) <= 14 * 60 ? Math.round(n) : 0;
}
