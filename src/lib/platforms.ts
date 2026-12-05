/**
 * The social platforms a post can be previewed for, and how each one shows
 * a post: where the caption is cut off behind "more", how long it may be,
 * and how many photos it shows. The fold points are close approximations of
 * each platform's feed; the platforms change them from time to time and by
 * screen size.
 */

export const PLATFORMS = ["instagram", "facebook", "x", "threads", "linkedin", "bluesky"] as const;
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
  x: { name: "X", limit: 280, fold: null, more: "", maxPhotos: 4 },
  threads: { name: "Threads", limit: 500, fold: null, more: "", maxPhotos: 20 },
  linkedin: { name: "LinkedIn", limit: 3000, fold: { chars: 210, lines: 3 }, more: "more", maxPhotos: 20 },
  bluesky: { name: "Bluesky", limit: 300, fold: null, more: "", maxPhotos: 4 },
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
