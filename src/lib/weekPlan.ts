/**
 * The week planner (Studio): one shoot becomes a week of posts, spread over
 * the photographer's platforms at good times of day, each with its own
 * angle, words and photos.
 *
 * The schedule is worked out here, by plain rules, so it is predictable
 * and needs no AI: which channel posts on which day and when, and a first
 * pick of photos so no two days show the same frame. The AI then writes
 * each post's angle and words, and may swap photos for better fits
 * (lib/weekPlanServer.ts).
 *
 * Pure: used by the server, the shoot page and tests.
 */
import { PLATFORM_RULES, type Platform } from "./platforms";
import type { Project, WeekChannel, WeekPlan, WeekPost } from "./types";

export const WEEK_CHANNELS: WeekChannel[] = ["instagram", "tiktok", "blog", "facebook", "linkedin", "threads", "x", "bluesky", "pinterest", "google"];

export const CHANNEL_NAMES: Record<WeekChannel, string> = {
  ...Object.fromEntries(Object.entries(PLATFORM_RULES).map(([id, rules]) => [id, rules.name])),
  tiktok: "TikTok",
  blog: "Blog",
} as Record<WeekChannel, string>;

/** How many posts each channel gets in a week, before the cap. */
const PER_WEEK: Record<WeekChannel, number> = { instagram: 3, tiktok: 2, blog: 1, facebook: 2, linkedin: 1, threads: 2, x: 2, bluesky: 2, pinterest: 2, google: 1 };

/** A week holds at most this many posts, and a day at most three. */
export const MAX_WEEK_POSTS = 12;
const MAX_PER_DAY = 3;

/**
 * Good times of day for each channel, local time, used in turn. These are
 * broad habits from the platforms' published engagement studies (mid-morning
 * and early evening for most feeds, mornings for LinkedIn, evenings for
 * TikTok), not promises for any one audience.
 */
const TIMES: Record<WeekChannel, string[]> = {
  instagram: ["11:00", "19:00", "13:00"],
  tiktok: ["19:00", "21:00"],
  blog: ["08:00"],
  facebook: ["09:00", "13:00"],
  linkedin: ["08:30"],
  threads: ["10:00", "20:00"],
  x: ["09:00", "12:00"],
  bluesky: ["10:00", "17:00"],
  pinterest: ["20:00", "14:00"],
  google: ["09:00"],
};

/** Which days of the week each channel prefers for its posts, by how many it has. */
const SPREAD: Record<number, number[]> = { 1: [1], 2: [1, 4], 3: [0, 2, 5] };

/** Characters each channel takes. The blog's "caption" is the short line used to share it. */
export const CHANNEL_LIMIT: Record<WeekChannel, number> = {
  ...Object.fromEntries(Object.entries(PLATFORM_RULES).map(([id, rules]) => [id, rules.limit])),
  // Facebook takes far more, but a week of posts reads best kept to Instagram's length.
  facebook: 2200,
  tiktok: 2200,
  blog: 300,
} as Record<WeekChannel, number>;

/** Photos a channel's post shows at most. */
const MAX_PHOTOS: Record<WeekChannel, number> = {
  ...Object.fromEntries(Object.entries(PLATFORM_RULES).map(([id, rules]) => [id, Math.min(10, rules.maxPhotos)])),
  tiktok: 6,
  blog: 3,
} as Record<WeekChannel, number>;

export function photoLimit(channel: WeekChannel): number {
  return MAX_PHOTOS[channel];
}

/** A post before its words are written. */
export type WeekSlot = Omit<WeekPost, "id" | "angle" | "caption" | "done"> & { label: string };

/** "2026-12-08" -> its weekday, 0 = Sunday, read as a calendar date (no time zone). */
export function weekdayOf(date: string, plusDays = 0): number {
  const [y, m, d] = date.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d + plusDays)).getUTCDay();
}

/** The calendar date `plusDays` after `date`, "YYYY-MM-DD". */
export function addDays(date: string, plusDays: number): string {
  const [y, m, d] = date.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d + plusDays)).toISOString().slice(0, 10);
}

/** A real calendar date "YYYY-MM-DD", or null. */
export function readDate(value: unknown): string | null {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
  return addDays(value, 0) === value ? value : null;
}

/** "Mon, Dec 8" for a day of the plan. */
export function dayLabel(startsOn: string, day: number): string {
  const [y, m, d] = addDays(startsOn, day).split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d)).toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric", timeZone: "UTC" });
}

/** The channels a shoot's week can use: the chosen platforms, plus TikTok and the blog when those are written. */
export function weekChannels(project: Pick<Project, "reel" | "blog">, platforms: Platform[]): WeekChannel[] {
  const wanted = new Set<WeekChannel>(platforms);
  if (project.reel) wanted.add("tiktok");
  if (project.blog) wanted.add("blog");
  return WEEK_CHANNELS.filter((c) => wanted.has(c));
}

/** How many posts each channel gets: the usual counts, trimmed from the least central channels until the week fits. */
export function postCounts(channels: WeekChannel[]): Map<WeekChannel, number> {
  const counts = new Map(channels.map((c) => [c, PER_WEEK[c]]));
  const total = () => [...counts.values()].reduce((a, b) => a + b, 0);
  for (const channel of [...channels].reverse()) {
    if (total() <= MAX_WEEK_POSTS) break;
    if (channel !== "instagram" && (counts.get(channel) ?? 0) > 1) counts.set(channel, 1);
  }
  // Still too many channels for one week: the last ones wait for another shoot.
  for (const channel of [...channels].reverse()) {
    if (total() <= MAX_WEEK_POSTS) break;
    if (channel !== channels[0]) counts.delete(channel);
  }
  return counts;
}

/**
 * Lays out the week: which channel posts on which day, at what time, with
 * which photos. Rules: the first channel (Instagram, when chosen) opens the
 * week with the main post and nothing goes out before it; the blog goes out
 * on day two; posts lean toward the quietest nearby day; LinkedIn only on weekdays; no channel twice in
 * a day; at most three posts a day; photos rotate so no two posts after the
 * main one start with the same frame until every photo has had a turn.
 */
export function planSlots(project: Pick<Project, "photos" | "carousel" | "blog" | "reel">, channels: WeekChannel[], startsOn: string): WeekSlot[] {
  const counts = postCounts(channels);
  const placed: WeekSlot[] = [];
  const lead = channels[0];
  const fits = (channel: WeekChannel, day: number, time: string) =>
    // Day one opens with the main post: other channels follow it later that day, never before.
    !(day === 0 && channel !== lead && time <= TIMES[lead][0]) &&
    day >= 0 &&
    day <= 6 &&
    placed.filter((s) => s.day === day).length < MAX_PER_DAY &&
    !placed.some((s) => s.day === day && s.channel === channel) &&
    !(channel === "linkedin" && [0, 6].includes(weekdayOf(startsOn, day)));

  channels.forEach((channel, index) => {
    const count = counts.get(channel) ?? 0;
    // Channels after the first are nudged a day apart, so the week doesn't bunch up.
    const shift = channel === "instagram" || channel === "blog" ? 0 : index % 2;
    (SPREAD[count] ?? SPREAD[1]).slice(0, count).forEach((wanted, n) => {
      const isMain = channel === lead && n === 0;
      const start = isMain ? 0 : Math.min(6, wanted + shift);
      const times = TIMES[channel];
      const time = times[n % times.length];
      // The quietest free day next to the one wanted (the main post stays on day one), else the nearest free day.
      const order = [0, 1, -1, 2, -2, 3, -3, 4, -4, 5, -5, 6, -6].map((step) => start + step).filter((d) => fits(channel, d, time));
      const load = (d: number) => placed.filter((s) => s.day === d).length;
      const near = order.filter((d) => Math.abs(d - start) <= (isMain ? 0 : 1));
      const day = near.length ? near.reduce((best, d) => (load(d) < load(best) ? d : best)) : order[0];
      if (day === undefined) return;
      placed.push({ day, time, channel, photoIds: [], label: "" });
    });
  });

  placed.sort((a, b) => a.day - b.day || a.time.localeCompare(b.time));
  assignPhotos(project, placed);
  return placed.map((slot, i) => ({ ...slot, label: `S${i + 1}` }));
}

/** A first pick of photos for each post (the AI may choose others). */
function assignPhotos(project: Pick<Project, "photos" | "carousel" | "blog" | "reel">, slots: WeekSlot[]): void {
  const known = new Set(project.photos.map((p) => p.id));
  const real = (ids: (string | null | undefined)[]) => ids.filter((id): id is string => !!id && known.has(id));
  const carousel = real(project.carousel?.slides.map((s) => s.photoId) ?? []);
  // Single-photo posts take turns through every photo, the post's own order first.
  const pool = [...new Set([...carousel, ...project.photos.map((p) => p.id)])];
  let next = carousel.length > 1 ? 1 : 0;
  let mainDone = false;
  for (const slot of slots) {
    if (!mainDone && slot.channel !== "tiktok" && slot.channel !== "blog") {
      // The week's first feed post is the main post: the social post's own photos, in its order.
      slot.photoIds = (carousel.length ? carousel : pool).slice(0, MAX_PHOTOS[slot.channel]);
      mainDone = true;
    } else if (slot.channel === "tiktok") {
      slot.photoIds = real(project.reel?.shots.map((s) => s.photoId) ?? []).slice(0, MAX_PHOTOS.tiktok);
    } else if (slot.channel === "blog") {
      slot.photoIds = real(project.blog?.photoIds ?? []).slice(0, MAX_PHOTOS.blog);
    } else if (pool.length) {
      slot.photoIds = [pool[next % pool.length]];
      next++;
    }
  }
}

/** The posts in the order they go out. */
export function sortedPosts(plan: WeekPlan): WeekPost[] {
  return [...plan.posts].sort((a, b) => a.day - b.day || a.time.localeCompare(b.time));
}
