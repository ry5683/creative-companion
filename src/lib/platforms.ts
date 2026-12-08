/**
 * The social platforms a post can be previewed for, and how each one shows
 * a post: where the caption is cut off behind "more", how long it may be,
 * and how many photos it shows. The fold points are close approximations of
 * each platform's feed; the platforms change them from time to time and by
 * screen size.
 */

export const PLATFORMS = ["instagram", "facebook", "x", "threads", "linkedin", "bluesky", "pinterest", "google"] as const;
export type Platform = (typeof PLATFORMS)[number];

export interface PlatformRules {
  name: string;
  /** The most characters a post can have. */
  limit: number;
  /** Where the feed cuts the caption: characters, and lines. */
  fold: { chars: number; lines: number } | null;
  /** The word on the "more" link. */
  more: string;
  /** The most photos one post can show. */
  maxPhotos: number;
}

export const PLATFORM_RULES: Record<Platform, PlatformRules> = {
  instagram: { name: "Instagram", limit: 2200, fold: { chars: 125, lines: 2 }, more: "more", maxPhotos: 20 },
  facebook: { name: "Facebook", limit: 63206, fold: { chars: 477, lines: 5 }, more: "See more", maxPhotos: 80 },
  // Up from 4 on November 12, 2026 (posting through X's API still takes 4: social/accounts.ts).
  x: { name: "X", limit: 280, fold: null, more: "", maxPhotos: 20 },
  threads: { name: "Threads", limit: 500, fold: null, more: "", maxPhotos: 20 },
  linkedin: { name: "LinkedIn", limit: 3000, fold: { chars: 210, lines: 3 }, more: "more", maxPhotos: 20 },
  bluesky: { name: "Bluesky", limit: 300, fold: null, more: "", maxPhotos: 4 },
  // A pin: one photo (or up to 5 as a carousel pin), a title, a description of up to 500 characters and a link.
  pinterest: { name: "Pinterest", limit: 500, fold: { chars: 60, lines: 2 }, more: "more", maxPhotos: 5 },
  // A Google Business Profile update: one photo, up to 1,500 characters and a button. Shows on Google Search and Maps.
  google: { name: "Google Business", limit: 1500, fold: { chars: 180, lines: 4 }, more: "More", maxPhotos: 1 },
};

/**
 * Pinterest and Google Business Profile posts carry more than words and
 * photos: a pin has a title and a link (where a tap on it goes), and a
 * Google update has a button ("Book", "Learn more") and where it goes.
 */
export const PIN_TITLE_LIMIT = 100;

export const GOOGLE_BUTTONS = ["BOOK", "LEARN_MORE", "SIGN_UP", "CALL"] as const;
export type GoogleButton = (typeof GOOGLE_BUTTONS)[number];
export const GOOGLE_BUTTON_WORDS: Record<GoogleButton, string> = {
  BOOK: "Book",
  LEARN_MORE: "Learn more",
  SIGN_UP: "Sign up",
  CALL: "Call now",
};

export const DEFAULT_PLATFORMS: Platform[] = ["instagram"];

/** Keeps known platforms, in the standard order, without repeats. Never empty. */
export function cleanPlatforms(value: unknown): Platform[] {
  if (!Array.isArray(value)) return [...DEFAULT_PLATFORMS];
  const chosen = PLATFORMS.filter((p) => value.includes(p));
  return chosen.length > 0 ? chosen : [...DEFAULT_PLATFORMS];
}

/**
 * The caption as the feed first shows it. `cut` is true when the rest is
 * hidden behind "more"; the shown part ends at a word, never mid-word.
 */
export function foldCaption(text: string, platform: Platform): { shown: string; cut: boolean } {
  const trimmed = text.trim();
  const fold = PLATFORM_RULES[platform].fold;
  if (!fold) return { shown: trimmed, cut: false };
  let shown = trimmed;
  const lines = shown.split("\n");
  if (lines.length > fold.lines) shown = lines.slice(0, fold.lines).join("\n");
  if (shown.length > fold.chars) {
    const slice = shown.slice(0, fold.chars);
    const space = slice.search(/\s\S*$/);
    shown = space > fold.chars / 2 ? slice.slice(0, space) : slice;
  }
  shown = shown.trimEnd();
  return { shown, cut: shown.length < trimmed.length };
}

/** What would stop the post going out as previewed, in plain words. */
export function platformWarnings(platform: Platform, caption: string, photoCount: number): string[] {
  const rules = PLATFORM_RULES[platform];
  const warnings: string[] = [];
  const length = [...caption.trim()].length;
  if (length > rules.limit) {
    warnings.push(
      `${rules.name} allows ${rules.limit.toLocaleString("en-US")} characters${platform === "x" ? " (more with X Premium)" : ""}; this caption has ${length.toLocaleString("en-US")}.`,
    );
  }
  if (photoCount > rules.maxPhotos) {
    warnings.push(`${rules.name} shows up to ${rules.maxPhotos} photos, so only the first ${rules.maxPhotos} would go out.`);
  }
  return warnings;
}

/**
 * What each platform takes in one post once videos are involved, checked
 * December 2026 against each platform's help pages and announcements:
 *
 * - Instagram: up to 20 photos and videos, mixed. In a carousel each video
 *   can run 60 seconds; a video on its own goes out as a Reel (15 minutes).
 * - Facebook: photos and videos mixed in one post.
 * - X: up to 20 photos and videos, mixed (since November 12, 2026).
 * - Threads: up to 20 photos and videos, mixed; each video up to 5 minutes.
 * - LinkedIn: up to 20 photos, or one video (15 minutes), never both.
 * - Bluesky: up to 4 photos, or one video (10 minutes since August 2026), never both.
 * - TikTok: one video (10 minutes when uploaded), or a photo post of up to
 *   35 photos, never both.
 * - Pinterest: one video pin (15 minutes), or a pin of up to 5 photos.
 * - Google Business Profile: one photo, or one video of up to 30 seconds. (A TikTok video can still be edited together
 *   from photos and clips: that's one video.)
 */
export interface MediaRules {
  /** True when one post can hold photos and videos together. */
  mixes: boolean;
  /** The most videos one post can hold. */
  maxVideos: number;
  /** The longest a video can be, in seconds: alone, and in a post with other photos or videos. */
  videoSeconds: { alone: number; together: number };
}

export const MEDIA_RULES: Record<Platform | "tiktok", MediaRules> = {
  instagram: { mixes: true, maxVideos: 20, videoSeconds: { alone: 15 * 60, together: 60 } },
  facebook: { mixes: true, maxVideos: 80, videoSeconds: { alone: 4 * 3600, together: 4 * 3600 } },
  x: { mixes: true, maxVideos: 20, videoSeconds: { alone: 140, together: 140 } },
  threads: { mixes: true, maxVideos: 20, videoSeconds: { alone: 5 * 60, together: 5 * 60 } },
  linkedin: { mixes: false, maxVideos: 1, videoSeconds: { alone: 15 * 60, together: 15 * 60 } },
  bluesky: { mixes: false, maxVideos: 1, videoSeconds: { alone: 10 * 60, together: 10 * 60 } },
  tiktok: { mixes: false, maxVideos: 1, videoSeconds: { alone: 10 * 60, together: 10 * 60 } },
  pinterest: { mixes: false, maxVideos: 1, videoSeconds: { alone: 15 * 60, together: 15 * 60 } },
  google: { mixes: false, maxVideos: 1, videoSeconds: { alone: 30, together: 30 } },
};

/** One photo or video in a post, as far as the platforms care. */
export interface MediaItem {
  kind: "image" | "video";
  /** A video's length, when known. */
  seconds?: number;
}

/** A platform's limit: "60 seconds", "15 minutes", "4 hours". */
function duration(seconds: number): string {
  if (seconds <= 60) return `${seconds} seconds`;
  const minutes = seconds / 60;
  if (minutes < 60) return `${Number.isInteger(minutes) ? minutes : minutes.toFixed(1)} minute${minutes === 1 ? "" : "s"}`;
  return `${seconds / 3600} hours`;
}

/** A video's own length, as a player shows it: "1:30". */
function clock(seconds: number): string {
  const s = Math.round(seconds);
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
}

/**
 * What a platform would refuse about a post's photos and videos, in plain
 * words; empty when it takes them as they are. Unlike platformWarnings,
 * these stop a post: the platform won't accept it.
 */
export function mediaProblems(platform: Platform | "tiktok", items: MediaItem[]): string[] {
  const rules = MEDIA_RULES[platform];
  const name = platform === "tiktok" ? "TikTok" : PLATFORM_RULES[platform].name;
  const videos = items.filter((i) => i.kind === "video");
  const photos = items.length - videos.length;
  const problems: string[] = [];
  if (videos.length === 0) return problems;
  if (!rules.mixes && photos > 0) {
    problems.push(
      rules.maxVideos === 1
        ? `${name} takes photos or one video in a post, not both.`
        : `${name} doesn't take photos and videos in the same post.`,
    );
  } else if (videos.length > rules.maxVideos) {
    problems.push(`${name} takes ${rules.maxVideos === 1 ? "one video" : `${rules.maxVideos} videos`} in a post; this one has ${videos.length}.`);
  }
  const limit = items.length > 1 ? rules.videoSeconds.together : rules.videoSeconds.alone;
  const long = videos.filter((v) => (v.seconds ?? 0) > limit);
  if (long.length > 0) {
    const where = items.length > 1 && rules.videoSeconds.together < rules.videoSeconds.alone ? " in a post with other photos or videos" : "";
    problems.push(
      `${name} takes videos up to ${duration(limit)}${where}; ${long.length === 1 ? `one here runs ${clock(long[0].seconds ?? 0)}` : `${long.length} here run longer`}.`,
    );
  }
  return problems;
}
