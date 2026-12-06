import type { DraftKind, FeedbackScope, PreferenceTarget } from "./types";

/** Pure helpers for classifying feedback. Shared by the server and the browser. */

/* --------------------------------------------------------- classification */

const FACT = /^(that'?s|that is|this is|those are|these are|she'?s|he'?s|they'?re|she is|he is|they are|her name|his name|their name|it was|it's actually|actually,? (it|she|he|they))\b/i;
/** "That was the second dance": a correction about what happened, unlike "That was too long". */
const FACT_WAS = /^(that|this|it) (was|were) (the|her|his|their|our|a|an) (?!bit\b|little\b|lot\b)/i;
/** "The ceremony was at 4, not 3": a fact set right. */
const FACT_NOT = /\b(was|were|is|are)\b[^.?!]*,\s*not\b/i;
const REMEMBER =
  /\b(remember|from now on|in (the )?future|going forward|every time|for all (my|our|future)|always|never|don'?t ever|stop (using|saying|writing)|in general|generally|my (posts|captions|writing|blogs?|blog posts|style))\b/i;
const HABIT = /^(i|we) (don'?t|do not|never|always|usually|prefer|like to|love to|avoid|hate|rarely)\b/i;
const PROJECT =
  /\b(this shoot|this session|this wedding|this event|this client|this couple|this family|this set|these posts|all of these|this one only|for them|this project|this (whole )?day)\b/i;

/**
 * A first guess at where feedback belongs. The creator sees it and can change
 * it before saving; the guess is never applied on its own.
 */
export function suggestScope(text: string, kind: DraftKind | null): { scope: FeedbackScope; appliesTo: PreferenceTarget } {
  const t = text.trim();
  let scope: FeedbackScope = "draft";
  if (FACT.test(t) || FACT_WAS.test(t) || FACT_NOT.test(t)) scope = "fact";
  else if (REMEMBER.test(t) || HABIT.test(t)) scope = PROJECT.test(t) && !/\bremember\b/i.test(t) ? "project" : "creator";
  else if (PROJECT.test(t)) scope = "project";
  return { scope, appliesTo: scope === "creator" ? targetFrom(t) : kind ?? "all" };
}

/** The kind of writing a forever preference names ("captions", "blog"), or all writing when it names none. */
export function targetFrom(text: string): PreferenceTarget {
  if (/\b(tiktok|reels?|videos?|shots?|hook|music|sound)\b/i.test(text)) return "reel";
  if (/\b(captions?|instagram|carousel|slides?|social)\b/i.test(text)) return "carousel";
  if (/\b(blogs?|posts?|articles?)\b/i.test(text)) return "blog";
  if (/\b(narratives?)\b/i.test(text)) return "narrative";
  // A preference stated while reviewing one draft still applies to every kind
  // of writing unless it names one; the creator can narrow it.
  return "all";
}

/* ------------------------------------------------------------- similarity */

const STOP = new Set(
  `a an and are as at be but by for from has have i in is it its me more less make my of on or our so that the
  this to too was we with you your just please one bit little lot much very really here there it's`.split(/\s+/),
);

function words(text: string): Set<string> {
  return new Set(
    text
      .toLowerCase()
      .replace(/[^a-z0-9\s'-]/g, " ")
      .split(/\s+/)
      .map((w) => w.replace(/^'+|'+$/g, "").replace(/(ing|ed|es|s)$/, ""))
      .filter((w) => w.length > 2 && !STOP.has(w)),
  );
}

/** Rough overlap of the meaningful words in two instructions, 0 to 1. */
export function similarity(a: string, b: string): number {
  const x = words(a);
  const y = words(b);
  if (x.size === 0 || y.size === 0) return 0;
  let shared = 0;
  for (const w of x) if (y.has(w)) shared += 1;
  return shared / Math.min(x.size, y.size);
}

export const SIMILAR = 0.6;

