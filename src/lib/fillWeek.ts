import { mayPost } from "./okToPost";
import { mediaProblems } from "./platforms";
import { API_MAX_PHOTOS, textProblem, type Platform, type ScheduledStatus } from "./social/accounts";
import { USUAL_HOURS } from "./social/bestTime";
import type { SocialPost } from "./socialPost";
import type { Project } from "./types";

/**
 * "Fill my week": the companion spreads your approved social posts that
 * aren't planned yet over the empty days ahead, one a day, each at a good
 * hour, across every shoot. The oldest approved post goes first, so nothing
 * waits forever. Days that already have something planned are left alone.
 *
 * Worked out here, without AI, so it costs nothing; the voice runner
 * (lib/voiceAgent/run.ts) then puts each one on the calendar the same way
 * "Post it for me" does (lib/scheduleSocial.ts). Pure, so the rules can be
 * tested.
 */

/** How many days ahead he fills, starting on the day you name. */
export const FILL_DAYS = 7;

/** Never plan a post sooner than this from now, so there's a moment to change your mind (as bestTime.ts does). */
const LEAD_MINUTES = 30;

/** Why a shoot's social post can't go on the calendar, or null when it can. */
export function whyNotFillable(project: Project, post: SocialPost | null): string | null {
  if (project.sample) return "it's the sample shoot";
  if (!mayPost(project)) return "it's set to Don't post";
  if (!post || !project.carousel) return "it has no social post";
  if (!project.carousel.approved) return "its social post isn't approved";
  // Planned posts hold photos only for now (components/SchedulePost.tsx says the same).
  if (post.photos.some((p) => p.kind === "video")) return "its post has a video";
  return null;
}

/** The platforms a post can go to as written: each one's words and photos must fit its rules. */
export function platformsFor(post: SocialPost, platforms: Platform[]): Platform[] {
  return platforms.filter((p) => {
    const photos = post.photos.slice(0, API_MAX_PHOTOS[p]);
    return !textProblem(p, post.wordsFor(p), photos.length) && mediaProblems(p, photos).length === 0;
  });
}

/** "YYYY-MM-DD" plus some days, in the device's own calendar. */
function dayAfter(day: string, add: number): Date {
  const [y, m, d] = day.split("-").map(Number);
  return new Date(y, m - 1, d + add);
}

const dayKey = (at: Date) => `${at.getFullYear()}-${String(at.getMonth() + 1).padStart(2, "0")}-${String(at.getDate()).padStart(2, "0")}`;

export interface FillInput {
  /** Shoots whose social post can go out, in any order. `updatedAt` is when it last changed. */
  shoots: { id: string; name: string; updatedAt: string }[];
  /** What's on the calendar already. */
  calendar: { projectId: string; ref: string; publishAt: string; status: ScheduledStatus }[];
  /** The first day to fill, "YYYY-MM-DD", in the device's own calendar. */
  startsOn: string;
  /** The platforms the posts go to, for the usual good hours. */
  platforms: Platform[];
  /** Your own best hours from your results, best first, when there are enough. */
  ownHours?: number[];
  /** Now, in milliseconds. */
  now: number;
}

export interface FillSlot {
  shootId: string;
  name: string;
  /** When it goes out, as an ISO time. */
  at: string;
}

/** A post that will still go out, or did: what makes a day taken. */
const LIVE: ReadonlySet<ScheduledStatus> = new Set(["scheduled", "waiting", "publishing", "published"]);

/** Which shoot goes on which empty day, and at what time. Empty when there's nothing to plan or no room. */
export function fillWeek(input: FillInput): FillSlot[] {
  // A shoot whose social post is already planned (or went out, or is being retried) isn't planned twice.
  const planned = new Set(input.calendar.filter((p) => p.ref === "social" && p.status !== "canceled").map((p) => p.projectId));
  const waiting = input.shoots.filter((s) => !planned.has(s.id)).sort((a, b) => a.updatedAt.localeCompare(b.updatedAt));
  const taken = new Set(input.calendar.filter((p) => LIVE.has(p.status)).map((p) => dayKey(new Date(p.publishAt))));
  const hours = input.ownHours?.length ? input.ownHours : USUAL_HOURS[input.platforms[0] ?? "instagram"];
  const earliest = input.now + LEAD_MINUTES * 60_000;

  const slots: FillSlot[] = [];
  for (let day = 0; day < FILL_DAYS && slots.length < waiting.length; day++) {
    const date = dayAfter(input.startsOn, day);
    if (taken.has(dayKey(date))) continue;
    // The best hour that's still ahead on that day; a day whose good hours have all passed is skipped.
    const hour = hours.find((h) => new Date(date.getFullYear(), date.getMonth(), date.getDate(), h).getTime() >= earliest);
    if (hour === undefined) continue;
    const shoot = waiting[slots.length];
    slots.push({ shootId: shoot.id, name: shoot.name, at: new Date(date.getFullYear(), date.getMonth(), date.getDate(), hour).toISOString() });
  }
  return slots;
}
