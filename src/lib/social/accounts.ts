/**
 * Connected accounts: the social accounts the app can post to, read
 * replies from and read results from, on the person's behalf (Studio).
 *
 * This file is plain data with no server code, so Settings, the calendar
 * and the server all read the same list. Nothing here is about photography:
 * any business with a social account uses the same pieces.
 *
 * Each platform has its own sign-in ("connect") and its own rules. What
 * each one allows the app to do is listed in CAN, in plain words, so the
 * page never offers something the platform won't do.
 */
import type { PostResults } from "./results";
import { PLATFORM_RULES, PLATFORMS, type Platform } from "../platforms";

export { PLATFORMS };
export type { Platform };

/** How someone connects: through the platform's own sign-in page, or (Bluesky) with an app password. */
export type ConnectKind = "oauth" | "app-password";

export const CONNECT_KIND: Record<Platform, ConnectKind> = {
  instagram: "oauth",
  facebook: "oauth",
  x: "oauth",
  threads: "oauth",
  linkedin: "oauth",
  bluesky: "app-password",
};

/** What the app can do with a connected account on each platform. */
export interface PlatformAbilities {
  /** Post photos and words. */
  publish: boolean;
  /** Read comments on posts and answer them. */
  comments: boolean;
  /** Read direct messages and answer them. */
  messages: boolean;
  /** Read how each post did (reach, likes, saves...). */
  results: boolean;
  /** What to tell people about this platform's limits, if anything. */
  note?: string;
}

export const CAN: Record<Platform, PlatformAbilities> = {
  instagram: {
    publish: true,
    comments: true,
    messages: true,
    results: true,
    note: "Needs an Instagram professional account (Business or Creator, both free).",
  },
  facebook: { publish: true, comments: true, messages: true, results: true, note: "Posts to a Facebook Page you manage, not a personal profile." },
  threads: { publish: true, comments: true, messages: false, results: true },
  bluesky: { publish: true, comments: true, messages: false, results: true },
  x: {
    publish: true,
    comments: true,
    messages: false,
    results: true,
    note: "X charges for reading replies and results, so those work only when the app's X plan includes them.",
  },
  linkedin: {
    publish: true,
    comments: false,
    messages: false,
    results: false,
    note: "LinkedIn lets apps post for you, but keeps comments and results for its approved partners.",
  },
};

export const PLATFORM_NAMES: Record<Platform, string> = Object.fromEntries(
  PLATFORMS.map((p) => [p, PLATFORM_RULES[p].name]),
) as Record<Platform, string>;

/** A connected account as the page sees it. Tokens never leave the server. */
export interface AccountView {
  platform: Platform;
  /** False until the founder has set the platform up (docs/publishing.md). */
  available: boolean;
  connected: boolean;
  /** "@studio.wren", "Wren Hollis Photography". */
  name: string | null;
  handle: string | null;
  /** "ok", or "reconnect" when the platform stopped accepting the sign-in. */
  status: "ok" | "reconnect" | null;
  connectedAt: string | null;
}

/** Statuses a scheduled post goes through. */
export type ScheduledStatus = "scheduled" | "publishing" | "published" | "failed" | "canceled";

/** One post on the calendar, going to one platform. */
export interface ScheduledPost {
  id: string;
  platform: Platform;
  /** The shoot (or other project) it came from, so the calendar can link back. */
  projectId: string;
  projectName: string;
  /** Which post of the project: "social", or "week:<id>" for a week-plan post. */
  ref: string;
  text: string;
  /** How many photos go with it. The photos themselves are links the server keeps. */
  photos: number;
  /** A small picture for the calendar: the first photo's id in the project, if any. */
  coverPhotoId: string | null;
  publishAt: string;
  status: ScheduledStatus;
  /** Why it failed, in plain words, when it did. */
  error: string | null;
  attempts: number;
  /** Where to see it once it's out. */
  url: string | null;
  publishedAt: string | null;
  /** How it did, once the platform has said (a day after it went out, updated after a week). */
  results?: PostResults | null;
}

/** Most posts waiting to go out at once, per person. */
export const MAX_WAITING = 300;
/** How far ahead a post can be scheduled. Photo links last until then plus a few days. */
export const MAX_DAYS_AHEAD = 60;
/** Tries before a post is marked failed. */
export const MAX_ATTEMPTS = 3;

/** The most photos each platform takes in one post through its API. */
export const API_MAX_PHOTOS: Record<Platform, number> = {
  instagram: 10,
  facebook: 10,
  threads: 10,
  linkedin: 9,
  x: 4,
  bluesky: 4,
};

/** Keeps known platforms, in order, without repeats. */
export function readPlatforms(value: unknown): Platform[] {
  if (!Array.isArray(value)) return [];
  return PLATFORMS.filter((p) => value.includes(p));
}

export function isPlatform(value: unknown): value is Platform {
  return typeof value === "string" && (PLATFORMS as readonly string[]).includes(value);
}

/** What the person sees while a post is out of their hands. */
export const STATUS_WORDS: Record<ScheduledStatus, string> = {
  scheduled: "Scheduled",
  publishing: "Posting now",
  published: "Posted",
  failed: "Didn't go out",
  canceled: "Canceled",
};

/**
 * Checks a time to post: a real date, not in the past (a minute of grace
 * for "post now"), and not more than MAX_DAYS_AHEAD days out.
 */
export function checkPublishAt(value: unknown, now = Date.now()): { at: string } | { error: string } {
  const at = typeof value === "string" ? Date.parse(value) : NaN;
  if (!Number.isFinite(at)) return { error: "Pick a day and time to post." };
  if (at < now - 60_000) return { error: "That time has already passed. Pick a later one." };
  if (at > now + MAX_DAYS_AHEAD * 86_400_000) return { error: `Posts can be scheduled up to ${MAX_DAYS_AHEAD} days ahead.` };
  return { at: new Date(at).toISOString() };
}

/** Why a platform would refuse this text, before it's sent: too long, or no words and no photos. */
export function textProblem(platform: Platform, text: string, photos: number): string | null {
  const length = [...text.trim()].length;
  const rules = PLATFORM_RULES[platform];
  if (length === 0 && photos === 0) return "There's nothing to post yet.";
  if (platform === "instagram" && photos === 0) return "Instagram needs at least one photo.";
  if (length > rules.limit) return `${rules.name} takes ${rules.limit.toLocaleString("en-US")} characters; this has ${length.toLocaleString("en-US")}.`;
  return null;
}
