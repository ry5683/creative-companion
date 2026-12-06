/**
 * Client review links (Studio): the shapes shared by the server, which
 * makes a link and records answers, the client's page (/approve), which
 * shows the posts and sends answers, and the shoot page, which shows the
 * photographer what came back.
 *
 * A link opens a snapshot: the shoot's posts as they were when it was
 * shared. Each post gets one answer at a time from the client: approve, or
 * ask for a change with a comment. A newer answer to the same post
 * replaces the older one.
 */
import { readFrame } from "./postFrame";
import type { PostFrame } from "./types";

/** How long a review link works. */
export const REVIEW_DAYS = 14;

/** The posts a client can answer, in the order they are shown. */
export const REVIEW_POSTS = ["post", "blog", "tiktok"] as const;
export type ReviewPostId = (typeof REVIEW_POSTS)[number];

export const REVIEW_POST_NAMES: Record<ReviewPostId, string> = {
  post: "Social post",
  blog: "Blog post",
  tiktok: "TikTok",
};

export type ReviewVerdict = "approve" | "changes";

export const MAX_COMMENT = 1000;
export const MAX_NAME = 60;

export interface ReviewBeat {
  text: string;
  voiceover: string;
  seconds: number;
  /** A link to the beat's photo, when it has one. */
  photo?: string;
}

export type ReviewPost =
  | { id: "post"; caption: string; photos: string[]; frame: PostFrame }
  | { id: "blog"; title: string; body: string; photos: string[] }
  | { id: "tiktok"; hook: string; caption: string; beats: ReviewBeat[] };

export interface ReviewSnapshot {
  v: 1;
  /** The shoot's name. */
  shoot: string;
  /** Who shared it: the photographer's name. */
  from: string;
  posts: ReviewPost[];
}

export interface ReviewAnswer {
  post: ReviewPostId;
  verdict: ReviewVerdict;
  comment: string;
  name: string;
  at: string;
}

/** What the client's page gets for a working link. */
export interface OpenedReview {
  snapshot: ReviewSnapshot;
  expiresAt: string;
  /** The latest answer to each post. */
  answers: ReviewAnswer[];
}

/** What the photographer sees on the shoot: the current link, if any, and what came back. */
export interface ReviewStatus {
  link: { createdAt: string; expiresAt: string } | null;
  /** The latest answer to each post, newest first. */
  answers: ReviewAnswer[];
}

export function isReviewPost(value: unknown): value is ReviewPostId {
  return typeof value === "string" && (REVIEW_POSTS as readonly string[]).includes(value);
}

/** Review tokens are 32 random bytes, base64url: 43 characters. */
const TOKEN = /^[A-Za-z0-9_-]{43}$/;

export function isReviewToken(value: unknown): value is string {
  return typeof value === "string" && TOKEN.test(value);
}

/** The client's page for a token. */
export function reviewPagePath(token: string): string {
  return `/approve?t=${encodeURIComponent(token)}`;
}

const str = (value: unknown, max: number) => (typeof value === "string" ? value.slice(0, max) : "");

/** Keeps only the latest answer to each post, newest first, and drops anything malformed. */
export function latestAnswers(raw: unknown): ReviewAnswer[] {
  if (!Array.isArray(raw)) return [];
  const latest = new Map<ReviewPostId, ReviewAnswer>();
  for (const entry of raw) {
    const a = (typeof entry === "object" && entry !== null ? entry : {}) as Record<string, unknown>;
    if (!isReviewPost(a.post) || (a.verdict !== "approve" && a.verdict !== "changes") || typeof a.at !== "string") continue;
    const answer: ReviewAnswer = { post: a.post, verdict: a.verdict, comment: str(a.comment, MAX_COMMENT), name: str(a.name, MAX_NAME), at: a.at };
    const before = latest.get(answer.post);
    if (!before || Date.parse(answer.at) >= Date.parse(before.at)) latest.set(answer.post, answer);
  }
  return [...latest.values()].sort((a, b) => Date.parse(b.at) - Date.parse(a.at));
}

/**
 * Checks a stored snapshot before it is shown to a client. Photo links must
 * point at the app's own photos (`photoOk`), so a page shown to someone's
 * client can't be made to load pictures from anywhere else.
 */
export function parseSnapshot(value: unknown, photoOk: (url: string) => boolean): ReviewSnapshot | null {
  if (typeof value !== "object" || value === null) return null;
  const s = value as Record<string, unknown>;
  if (s.v !== 1 || !Array.isArray(s.posts)) return null;
  const photos = (list: unknown) =>
    (Array.isArray(list) ? list : []).filter((url): url is string => typeof url === "string" && photoOk(url)).slice(0, 20);
  const posts: ReviewPost[] = [];
  for (const entry of s.posts) {
    const p = (typeof entry === "object" && entry !== null ? entry : {}) as Record<string, unknown>;
    if (posts.some((seen) => seen.id === p.id)) continue;
    if (p.id === "post") {
      posts.push({ id: "post", caption: str(p.caption, 4000), photos: photos(p.photos), frame: readFrame(p.frame) ?? "portrait" });
    } else if (p.id === "blog") {
      posts.push({ id: "blog", title: str(p.title, 300), body: str(p.body, 20000), photos: photos(p.photos) });
    } else if (p.id === "tiktok") {
      const beats = (Array.isArray(p.beats) ? p.beats : []).slice(0, 12).map((raw) => {
        const b = (typeof raw === "object" && raw !== null ? raw : {}) as Record<string, unknown>;
        const beat: ReviewBeat = {
          text: str(b.text, 200),
          voiceover: str(b.voiceover, 400),
          seconds: typeof b.seconds === "number" && Number.isFinite(b.seconds) ? Math.min(60, Math.max(0, b.seconds)) : 0,
        };
        if (typeof b.photo === "string" && photoOk(b.photo)) beat.photo = b.photo;
        return beat;
      });
      posts.push({ id: "tiktok", hook: str(p.hook, 200), caption: str(p.caption, 2200), beats });
    }
  }
  if (posts.length === 0) return null;
  posts.sort((a, b) => REVIEW_POSTS.indexOf(a.id) - REVIEW_POSTS.indexOf(b.id));
  return { v: 1, shoot: str(s.shoot, 200) || "A new shoot", from: str(s.from, 120), posts };
}

/** One line for the photographer, e.g. "Maria approved the blog post" or "Asked for changes to the TikTok". */
export function answerLine(answer: Pick<ReviewAnswer, "post" | "verdict" | "name">): string {
  const who = answer.name.trim() || "Your client";
  const what = REVIEW_POST_NAMES[answer.post].replace(/^[A-Z]/, (c) => (answer.post === "tiktok" ? c : c.toLowerCase()));
  return answer.verdict === "approve" ? `${who} approved the ${what}` : `${who} asked for changes to the ${what}`;
}
