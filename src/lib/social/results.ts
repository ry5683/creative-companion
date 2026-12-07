/**
 * Learning from results (Studio): how each published post did, read back
 * from the platform, turned into a few plain findings ("posts that open
 * with a question get about twice the likes and comments"), the person's
 * own best hours to post, and short notes for the drafts.
 *
 * Pure, and safe in the browser. Nothing here is about photography.
 *
 * How posts are compared: platforms differ a lot (a good X post and a good
 * Instagram post have very different numbers), so each post is measured
 * against the person's usual post on the same platform (the median). A
 * score of 2 means "twice as many likes, comments, shares and saves as
 * usual there". A finding needs enough posts on both sides and a clear
 * difference, so a lucky post or two never turns into advice.
 */
import { PLATFORMS, type Platform } from "./accounts";
import { OPENING_WORDS, type Opening } from "./features";
import type { PostFeatures } from "./store";

/** How a post did. Every number is optional: platforms share different ones. */
export interface PostResults {
  likes?: number;
  comments?: number;
  shares?: number;
  saves?: number;
  /** Different accounts that saw it. */
  reach?: number;
  /** Times it was seen (or played). */
  views?: number;
}

export const RESULT_NAMES: Record<keyof PostResults, string> = {
  likes: "likes",
  comments: "comments",
  shares: "shares",
  saves: "saves",
  reach: "people reached",
  views: "views",
};

/** A published post with what it was like and how it did. */
export interface MeasuredPost {
  id: string;
  platform: Platform;
  projectId: string;
  projectName: string;
  text: string;
  url: string | null;
  coverPhotoId: string | null;
  publishedAt: string;
  features: PostFeatures;
  results: PostResults;
}

/** Reads results saved by the server, keeping only real, non-negative whole numbers. */
export function readResults(value: unknown): PostResults | null {
  if (!value || typeof value !== "object") return null;
  const out: PostResults = {};
  for (const key of Object.keys(RESULT_NAMES) as (keyof PostResults)[]) {
    const n = Number((value as Record<string, unknown>)[key]);
    if ((value as Record<string, unknown>)[key] !== undefined && (value as Record<string, unknown>)[key] !== null && Number.isFinite(n) && n >= 0) {
      out[key] = Math.round(Math.min(n, 1e12));
    }
  }
  return Object.keys(out).length ? out : null;
}

/** Likes, comments, shares and saves together: people doing something with the post. */
export function interactions(r: PostResults): number {
  return (r.likes ?? 0) + (r.comments ?? 0) + (r.shares ?? 0) + (r.saves ?? 0);
}

function median(values: number[]): number {
  if (!values.length) return 0;
  const sorted = values.slice().sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}

/**
 * Each post's score: its interactions against the person's usual post on
 * the same platform. 1 is usual, 2 is twice as many. A platform where the
 * usual post gets nothing yet is measured against 1, so it doesn't divide
 * by zero and one like doesn't look like a miracle.
 */
export function scores(posts: MeasuredPost[]): Map<string, number> {
  const usual = new Map<Platform, number>();
  for (const platform of PLATFORMS) {
    const own = posts.filter((p) => p.platform === platform).map((p) => interactions(p.results));
    if (own.length) usual.set(platform, Math.max(1, median(own)));
  }
  return new Map(posts.map((p) => [p.id, interactions(p.results) / (usual.get(p.platform) ?? 1)]));
}

/* ---------- Findings ---------- */

/** At least this many measured posts before anything is said. */
export const MIN_POSTS = 6;
/** Each side of a comparison needs this many posts. */
export const MIN_GROUP = 3;
/** A difference smaller than this (30%) is treated as no difference. */
export const MIN_LIFT = 1.3;

export interface Finding {
  /** What it's about, to keep one finding per measure. */
  measure: "opening" | "length" | "hashtags" | "photos" | "weekday" | "time";
  /** The plain sentence, as shown. */
  text: string;
  /** What to do about it, in a few words. */
  advice: string;
  /** How many times better (above 1) or worse (below 1) than the person's other posts. */
  lift: number;
  /** How many posts it's based on, on each side. */
  posts: number;
  others: number;
  /** For the drafts: a short note, or null when it's not about the words. */
  promptNote: string | null;
}

type Group = { label: string; test: (f: PostFeatures) => boolean | null };

const lengthOf = (f: PostFeatures) => f.chars ?? null;
const WEEKDAYS = ["Sundays", "Mondays", "Tuesdays", "Wednesdays", "Thursdays", "Fridays", "Saturdays"];

/** "about twice", "about 1.5 times", "about half". */
export function timesWords(lift: number): string {
  if (lift >= 1.9 && lift < 2.2) return "about twice";
  if (lift >= 2.2) return `about ${String(Math.round(lift * 2) / 2)} times`;
  if (lift >= 1) return `about ${(Math.round(lift * 10) / 10).toFixed(1).replace(/\.0$/, "")} times`;
  if (lift > 0.4 && lift <= 0.6) return "about half";
  return `about ${Math.round((1 - lift) * 100)}% fewer`;
}

/** "got about twice the likes, comments, shares and saves of your other posts." */
export function comparedWords(lift: number, others = "your other posts"): string {
  const words = timesWords(lift);
  if (lift >= 1 || words === "about half") return `got ${words} the likes, comments, shares and saves of ${others}.`;
  return `got ${words} likes, comments, shares and saves than ${others}.`;
}

/** Each measure, as groups of posts that can be compared with the rest. */
const MEASURES: { measure: Finding["measure"]; groups: Group[]; words: (label: string) => { subject: string; doMore: string; doLess: string; note: string | null } }[] = [
  {
    measure: "opening",
    groups: (Object.keys(OPENING_WORDS) as Opening[]).map((o) => ({ label: o, test: (f) => (f.opening ? f.opening === o : null) })),
    words: (label) => ({
      subject: `Posts that open with ${OPENING_WORDS[label as Opening]}`,
      doMore: `Open more posts with ${OPENING_WORDS[label as Opening]}.`,
      doLess: `Try opening with something other than ${OPENING_WORDS[label as Opening]}.`,
      note: `Openings with ${OPENING_WORDS[label as Opening]}`,
    }),
  },
  {
    measure: "length",
    groups: [
      { label: "short", test: (f) => (lengthOf(f) === null ? null : lengthOf(f)! < 150) },
      { label: "long", test: (f) => (lengthOf(f) === null ? null : lengthOf(f)! > 600) },
    ],
    words: (label) =>
      label === "short"
        ? { subject: "Short captions (a sentence or two)", doMore: "Keep captions short.", doLess: "Write a little more in your captions.", note: "Short captions (a sentence or two)" }
        : { subject: "Long captions (a full paragraph or more)", doMore: "Tell the longer story more often.", doLess: "Keep captions shorter.", note: "Long captions that tell the story" },
  },
  {
    measure: "hashtags",
    groups: [
      { label: "none", test: (f) => (f.hashtags === undefined ? null : f.hashtags === 0) },
      { label: "many", test: (f) => (f.hashtags === undefined ? null : f.hashtags > 5) },
    ],
    words: (label) =>
      label === "none"
        ? { subject: "Posts without hashtags", doMore: "You can skip hashtags.", doLess: "Add a few hashtags.", note: "Posts without hashtags" }
        : { subject: "Posts with more than 5 hashtags", doMore: "Keep using a good handful of hashtags.", doLess: "Use 5 hashtags or fewer.", note: "More than 5 hashtags" },
  },
  {
    measure: "photos",
    groups: [
      { label: "one", test: (f) => (f.photos === undefined ? null : f.photos === 1) },
      { label: "many", test: (f) => (f.photos === undefined ? null : f.photos >= 5) },
    ],
    words: (label) =>
      label === "one"
        ? { subject: "Single-photo posts", doMore: "Post one strong photo more often.", doLess: "Share a few photos together (a carousel).", note: null }
        : { subject: "Posts with 5 or more photos", doMore: "Share bigger sets of photos (carousels).", doLess: "Pick fewer, stronger photos.", note: null },
  },
  {
    measure: "weekday",
    groups: WEEKDAYS.map((_, day) => ({ label: String(day), test: (f) => (f.weekday === undefined ? null : f.weekday === day) })),
    words: (label) => ({
      subject: `Posts on ${WEEKDAYS[Number(label)]}`,
      doMore: `Post on ${WEEKDAYS[Number(label)]} more often.`,
      doLess: `Post on other days than ${WEEKDAYS[Number(label)]}.`,
      note: null,
    }),
  },
];

/**
 * What the person's results say, strongest first, one finding per measure.
 * Empty until there are MIN_POSTS measured posts.
 */
export function findings(posts: MeasuredPost[]): Finding[] {
  if (posts.length < MIN_POSTS) return [];
  const score = scores(posts);
  const out: Finding[] = [];
  for (const { measure, groups, words } of MEASURES) {
    let best: Finding | null = null;
    for (const group of groups) {
      const known = posts.filter((p) => group.test(p.features) !== null);
      const inside = known.filter((p) => group.test(p.features));
      const outside = known.filter((p) => !group.test(p.features));
      if (inside.length < MIN_GROUP || outside.length < MIN_GROUP) continue;
      const a = median(inside.map((p) => score.get(p.id) ?? 0));
      const b = median(outside.map((p) => score.get(p.id) ?? 0));
      if (b <= 0 && a <= 0) continue;
      const lift = b <= 0 ? 3 : a / b;
      if (lift < MIN_LIFT && lift > 1 / MIN_LIFT) continue;
      const w = words(group.label);
      const better = lift >= 1;
      const finding: Finding = {
        measure,
        text: `${w.subject} ${comparedWords(lift)}`,
        advice: better ? w.doMore : w.doLess,
        lift: Math.round(lift * 100) / 100,
        posts: inside.length,
        others: outside.length,
        promptNote: w.note ? `${w.note} ${better ? "do well" : "do less well"} for this account (${inside.length} posts).` : null,
      };
      const strength = (f: Finding) => Math.abs(Math.log(f.lift));
      if (!best || strength(finding) > strength(best)) best = finding;
    }
    if (best) out.push(best);
  }
  return out.sort((x, y) => Math.abs(Math.log(y.lift)) - Math.abs(Math.log(x.lift)));
}

/* ---------- Best hours ---------- */

/** Posts at an hour (within an hour either side) before it counts. */
const MIN_AT_HOUR = 2;

/**
 * The person's own best hours to post (local time, best first), for one
 * platform when it has enough posts, otherwise across all of them. Empty
 * until there's enough to say: then the usual hours (bestTime.ts) apply.
 */
export function bestHours(posts: MeasuredPost[], platform?: Platform): number[] {
  const own = platform ? posts.filter((p) => p.platform === platform) : [];
  const pool = own.length >= MIN_POSTS ? own : posts;
  if (pool.length < MIN_POSTS) return [];
  const score = scores(posts);
  const usual = median(pool.map((p) => score.get(p.id) ?? 0)) || 1;
  const byHour: { hour: number; score: number; n: number }[] = [];
  for (let hour = 0; hour < 24; hour++) {
    // Neighboring hours count too: 6 PM and 7 PM are the same evening.
    const near = pool.filter((p) => p.features.hour !== undefined && Math.min(Math.abs(p.features.hour - hour), 24 - Math.abs(p.features.hour - hour)) <= 1);
    const exact = near.filter((p) => p.features.hour === hour);
    if (near.length < MIN_AT_HOUR || exact.length === 0) continue;
    byHour.push({ hour, score: median(near.map((p) => score.get(p.id) ?? 0)), n: near.length });
  }
  const good = byHour.filter((h) => h.score >= usual * 1.15).sort((a, b) => b.score - a.score || b.n - a.n);
  const picked: number[] = [];
  for (const h of good) {
    if (picked.every((p) => Math.abs(p - h.hour) > 1)) picked.push(h.hour);
    if (picked.length === 3) break;
  }
  return picked;
}

/** "11 AM", "7 PM". */
export function hourWords(hour: number): string {
  const h = ((hour % 24) + 24) % 24;
  return `${h % 12 === 0 ? 12 : h % 12} ${h < 12 ? "AM" : "PM"}`;
}

/** Best hours for every platform that has an answer, plus "all", for the scheduler. */
export function bestHoursByPlatform(posts: MeasuredPost[]): Partial<Record<Platform | "all", number[]>> {
  const out: Partial<Record<Platform | "all", number[]>> = {};
  const all = bestHours(posts);
  if (all.length) out.all = all;
  for (const platform of PLATFORMS) {
    if (posts.filter((p) => p.platform === platform).length < MIN_POSTS) continue;
    const own = bestHours(posts, platform);
    if (own.length) out[platform] = own;
  }
  return out;
}

/** The time finding, for the report, when the best hours stand out. */
export function timeFinding(posts: MeasuredPost[]): Finding | null {
  const hours = bestHours(posts);
  if (!hours.length) return null;
  const score = scores(posts);
  const near = (p: MeasuredPost) => p.features.hour !== undefined && Math.abs(p.features.hour - hours[0]) <= 1;
  const inside = posts.filter(near);
  const outside = posts.filter((p) => p.features.hour !== undefined && !near(p));
  if (inside.length < MIN_AT_HOUR || outside.length < MIN_GROUP) return null;
  const rest = median(outside.map((p) => score.get(p.id) ?? 0));
  const lift = rest > 0 ? median(inside.map((p) => score.get(p.id) ?? 0)) / rest : 2;
  if (lift < MIN_LIFT) return null;
  return {
    measure: "time",
    text: `Posts that went out around ${hourWords(hours[0])} ${comparedWords(lift)}`,
    advice: `Post around ${hourWords(hours[0])}. "Best time" when scheduling now picks it for you.`,
    lift: Math.round(lift * 100) / 100,
    posts: inside.length,
    others: outside.length,
    promptNote: null,
  };
}

/**
 * A short section for the drafts (social posts), from the findings about
 * words. Written as tendencies, never rules: the person's voice comes first.
 */
export function resultsPromptSection(posts: MeasuredPost[]): string {
  const notes = findings(posts)
    .map((f) => f.promptNote)
    .filter((n): n is string => !!n)
    .slice(0, 3);
  if (!notes.length) return "";
  return `WHAT HAS WORKED ON THIS ACCOUNT (from how their published posts did; lean this way when it fits, never against their voice or their requests):\n${notes.map((n) => `- ${n}`).join("\n")}`;
}
