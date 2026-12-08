import { spreadPick } from "./gallery";
import type { Project } from "./types";

/**
 * Throwbacks: on a slow week, bring back a past shoot as a new post.
 *
 * A throwback is a new shoot made from an old one (lib/throwbackServer.ts):
 * its details, notes, credits, client gallery link and "OK to post?" answer
 * come along, with photos that weren't posted last time first. Because it
 * is an ordinary shoot, everything else (writing, review, the calendar,
 * posting, "OK to post?") works on it unchanged. `throwbackOf` says when the
 * shoot really happened, so the writer looks back instead of writing as if
 * it were this week.
 *
 * A past shoot that was never in the app can be a throwback too: on New
 * shoot, start from its client gallery link (or its photos) and say when it
 * was. Galleries are only read the allowed ways, by link and the ZIP the
 * photographer downloads (lib/gallery.ts).
 *
 * Never offered: shoots the client said not to post ("OK to post?" no),
 * the tour's sample shoot, throwbacks themselves, and recent shoots.
 *
 * Pure: the server, Home and tests use it.
 */

export interface ThrowbackOf {
  /** The shoot it came from, when it was in the app. */
  projectId?: string;
  /** That shoot's name. */
  name: string;
  /** The month it happened: "YYYY-MM". */
  when: string;
}

/** One past shoot worth bringing back, for Home. */
export interface ThrowbackIdea {
  projectId: string;
  name: string;
  when: string;
  /** "A year ago this month", "About 14 months ago". */
  whenWords: string;
  /** Why this one: "a year ago this month", "9 photos never posted". */
  why: string;
  /** Photos that were never in a post. */
  fresh: number;
  /** A photo to show beside it. */
  photoId: string | null;
  /** It has a client gallery link, which may hold more photos. */
  hasGallery: boolean;
}

/** A shoot must be at least this old before it's offered as a throwback. */
export const MIN_AGE_DAYS = 60;
/** The most photos a throwback starts with (a carousel's worth). */
export const THROWBACK_PHOTOS = 8;
/** Throwbacks offered on Home at once. */
export const IDEAS_SHOWN = 3;

const DAY = 24 * 60 * 60 * 1000;
const MONTH = /^(\d{4})-(0[1-9]|1[0-2])$/;
const MONTH_NAMES = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

/** Reads a saved or sent `throwbackOf`. Anything malformed reads as none. */
export function readThrowbackOf(value: unknown): ThrowbackOf | undefined {
  if (!value || typeof value !== "object") return undefined;
  const v = value as Record<string, unknown>;
  const when = typeof v.when === "string" && MONTH.test(v.when) ? v.when : null;
  const name = typeof v.name === "string" ? v.name.replace(/\s+/g, " ").trim().slice(0, 120) : "";
  if (!when || !name) return undefined;
  return { ...(typeof v.projectId === "string" && v.projectId ? { projectId: v.projectId } : {}), name, when };
}

/** A month ("YYYY-MM") a past shoot can be: not in the future, and not before 1990. */
export function readPastMonth(value: unknown, now = Date.now()): string | null {
  if (typeof value !== "string" || !MONTH.test(value)) return null;
  const today = new Date(now);
  const thisMonth = `${today.getUTCFullYear()}-${String(today.getUTCMonth() + 1).padStart(2, "0")}`;
  return value <= thisMonth && value >= "1990-01" ? value : null;
}

/** The month a shoot happened, as best known: when it was first exported, else when it was made in the app. */
export function shotMonth(project: Pick<Project, "createdAt" | "firstExportedAt">): string {
  return (project.firstExportedAt ?? project.createdAt).slice(0, 7);
}

/** Whole months between a "YYYY-MM" and now. */
export function monthsAgo(when: string, now = Date.now()): number {
  const [y, m] = when.split("-").map(Number);
  const today = new Date(now);
  return (today.getUTCFullYear() - y) * 12 + (today.getUTCMonth() + 1 - m);
}

/** "March 2025". */
export function monthWords(when: string): string {
  const [y, m] = when.split("-").map(Number);
  return `${MONTH_NAMES[m - 1]} ${y}`;
}

/** How long ago, said plainly: "a year ago this month", "about 14 months ago", "in March 2019". */
export function whenWords(when: string, now = Date.now()): string {
  const months = monthsAgo(when, now);
  if (months >= 12 && months % 12 === 0) return months === 12 ? "a year ago this month" : `${months / 12} years ago this month`;
  if (months < 1) return "this month";
  if (months < 24) return `about ${months} ${months === 1 ? "month" : "months"} ago`;
  if (months < 60) return `about ${Math.round(months / 12)} years ago`;
  return `in ${monthWords(when)}`;
}

/** Photos that were in a post: the social post's slides, the blog's photos, the TikTok's shots and the week plan's posts. */
export function postedPhotoIds(project: Project): Set<string> {
  const used = new Set<string>();
  for (const slide of project.carousel?.slides ?? []) if (slide.photoId) used.add(slide.photoId);
  for (const id of project.blog?.photoIds ?? []) used.add(id);
  for (const shot of project.reel?.shots ?? []) if (shot.photoId) used.add(shot.photoId);
  for (const post of project.weekPlan?.posts ?? []) for (const id of post.photoIds) used.add(id);
  return used;
}

/** Still photos only: a throwback is a photo post, and videos keep their heavy originals where they are. */
const stills = (project: Project) => project.photos.filter((p) => p.mediaKind !== "video");

/** True when a shoot may be brought back: old enough, has photos, and nothing says not to. */
export function canThrowback(project: Project, now = Date.now()): boolean {
  if (project.sample || project.okToPost === "no" || project.throwbackOf) return false;
  if (stills(project).length === 0) return false;
  return now - Date.parse(project.firstExportedAt ?? project.createdAt) >= MIN_AGE_DAYS * DAY;
}

/**
 * The past shoots worth bringing back, best first: a shoot from this month
 * a year or more ago (an anniversary reads naturally), then the ones with
 * the most photos never posted, then the oldest. A shoot already brought
 * back is left out.
 */
export function throwbackIdeas(projects: Project[], now = Date.now()): ThrowbackIdea[] {
  const brought = new Set(projects.map((p) => p.throwbackOf?.projectId).filter(Boolean));
  return projects
    .filter((p) => canThrowback(p, now) && !brought.has(p.id))
    .map((project) => {
      const when = shotMonth(project);
      const months = monthsAgo(when, now);
      const used = postedPhotoIds(project);
      const fresh = stills(project).filter((p) => !used.has(p.id));
      const anniversary = months >= 12 && months % 12 === 0;
      const why = anniversary
        ? whenWords(when, now)
        : fresh.length > 0
          ? `${fresh.length} ${fresh.length === 1 ? "photo" : "photos"} never posted`
          : "worth a second look";
      return {
        idea: {
          projectId: project.id,
          name: project.name,
          when,
          whenWords: whenWords(when, now),
          why,
          fresh: fresh.length,
          photoId: (fresh[0] ?? stills(project)[0])?.id ?? null,
          hasGallery: !!project.gallery,
        } satisfies ThrowbackIdea,
        rank: [anniversary ? 1 : 0, fresh.length, months] as const,
      };
    })
    .sort((a, b) => b.rank[0] - a.rank[0] || b.rank[1] - a.rank[1] || b.rank[2] - a.rank[2])
    .map((entry) => entry.idea);
}

/**
 * A slow week: nothing waiting for review and fewer than two posts approved
 * in the last seven days. That's when Home offers a throwback.
 */
export function isSlowWeek(waiting: number, approvedThisWeek: number): boolean {
  return waiting === 0 && approvedThisWeek < 2;
}

/** The photos a throwback starts with: never-posted ones first, spread across the shoot, then posted ones to fill up. */
export function throwbackPhotos(project: Project, room = THROWBACK_PHOTOS): string[] {
  const used = postedPhotoIds(project);
  const all = stills(project);
  const fresh = spreadPick(all.filter((p) => !used.has(p.id)), room);
  const fill = spreadPick(all.filter((p) => used.has(p.id)), room - fresh.length);
  const chosen = new Set([...fresh, ...fill].map((p) => p.id));
  // Kept in the shoot's own order, so the story still runs start to finish.
  return all.filter((p) => chosen.has(p.id)).map((p) => p.id);
}

/** For the writer (buildContext): when it really happened, so it reads as a look back. Empty for other shoots. */
export function throwbackForWriter(project: Pick<Project, "throwbackOf">, now = Date.now()): string {
  const of = project.throwbackOf;
  if (!of) return "";
  return `THROWBACK (this shoot happened in ${monthWords(of.when)}, ${whenWords(of.when, now)}; it is being shared again now)
- Write it as a look back. Never write as if it happened today, this week or recently, and never say "this weekend" or "yesterday".
- You may say how long ago it was (${whenWords(of.when, now)}). Do not invent what happened since, or how the people are doing now.`;
}
