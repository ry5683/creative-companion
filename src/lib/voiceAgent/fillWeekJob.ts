"use client";

import { api } from "../client";
import { addTask, endJob, setTask, startJob } from "../companion/jobs";
import { FILL_DAYS, fillWeek, platformsFor, whyNotFillable } from "../fillWeek";
import { askUpgrade, loadPlan } from "../planClient";
import { PLANS } from "../plans";
import { cleanPlatforms } from "../platforms";
import { scheduleSocialPost } from "../scheduleSocial";
import { PLATFORM_NAMES, type AccountView, type Platform, type ScheduledPost } from "../social/accounts";
import { whenWords } from "../social/bestTime";
import { DIRECT_POSTING } from "../social/directPosting";
import { socialPostOf, type SocialPost } from "../socialPost";
import type { Project, ProjectSummary } from "../types";

/**
 * The "fill my week" job on his board: he finds every approved social post
 * that isn't planned yet, across all your shoots, spreads them over the
 * empty days ahead (lib/fillWeek.ts) and puts each one on the calendar.
 *
 * Nothing goes out on its own: with direct posting on, each post asks
 * first (a notification and an email when it's time, and it goes out once
 * you press Post it); while it's off, each one comes back as a reminder
 * with the post ready to share. Each planned post is its own line on the
 * board, and Undo takes it off the calendar again.
 */

/** At most this many shoots are opened to look for posts, so a long list stays quick. */
const MAX_LOOKED_AT = 20;

/** "Instagram and Bluesky". */
const listed = (names: string[]) => (names.length > 1 ? `${names.slice(0, -1).join(", ")} and ${names.at(-1)}` : (names[0] ?? ""));

/** Where your posts go: your connected accounts, or (while direct posting is off) the platforms you post to. */
async function yourPlatforms(accounts: AccountView[]): Promise<Platform[]> {
  const [mine, features] = await Promise.all([
    DIRECT_POSTING
      ? Promise.resolve(accounts.filter((a) => a.connected && a.status === "ok").map((a) => a.platform))
      : api<{ settings: { platforms?: unknown } }>("/api/settings").then((r) => cleanPlatforms(r.settings.platforms)),
    api<{ on: string[] }>("/api/features").then((r) => new Set(r.on)),
  ]);
  // Pinterest and Google Business Profile only once their own step is done (lib/readiness.ts).
  return mine.filter((p) => features.has("pinterestGoogle") || (p !== "pinterest" && p !== "google"));
}

/** Runs the job; returns what was done, for the next plan. */
export async function fillTheWeek(job: string, startsOn: string, say: (line: string) => void): Promise<string> {
  const look = addTask(job, "Looking for approved posts to plan");
  const stop = (label: string, note?: string) => {
    setTask(job, look, { state: "failed", label, note });
    say(note ? `${label}. ${note}` : `${label}.`);
    return label.toLowerCase();
  };

  const plan = await loadPlan().catch(() => null);
  if (plan && !PLANS[plan.plan].features.has("autoPublish")) {
    askUpgrade({ plan: "studio", message: "Filling your week from every shoot comes with Studio." });
    return stop("Filling your week comes with Studio");
  }

  let calendar: { posts: ScheduledPost[]; accounts: AccountView[]; bestHours?: Partial<Record<Platform | "all", number[]>> };
  let platforms: Platform[];
  let summaries: ProjectSummary[];
  try {
    calendar = await api("/api/schedule");
    platforms = await yourPlatforms(calendar.accounts);
    summaries = (await api<{ projects: ProjectSummary[] }>("/api/projects")).projects;
  } catch (cause) {
    return stop("Couldn't read your calendar", (cause as Error).message);
  }
  if (platforms.length === 0) {
    return stop(
      "No platforms to plan for",
      DIRECT_POSTING ? "Connect your accounts in Settings first." : "Pick the platforms you post to in Settings first.",
    );
  }

  // Only shoots whose social post is approved and not on the calendar yet are opened.
  const onCalendar = new Set(calendar.posts.filter((p) => p.ref === "social" && p.status !== "canceled").map((p) => p.projectId));
  const maybe = summaries
    .filter((s) => !s.sample && !onCalendar.has(s.id) && s.drafts?.some((d) => d.kind === "carousel" && d.state === "approved"))
    .sort((a, b) => a.updatedAt.localeCompare(b.updatedAt))
    .slice(0, MAX_LOOKED_AT);
  const ready = new Map<string, { project: Project; post: SocialPost; platforms: Platform[] }>();
  for (const summary of maybe) {
    try {
      const { project } = await api<{ project: Project }>(`/api/projects/${summary.id}`);
      const post = socialPostOf(project);
      if (whyNotFillable(project, post) || !post) continue;
      const fits = platformsFor(post, platforms);
      if (fits.length) ready.set(project.id, { project, post, platforms: fits });
    } catch {
      // A shoot that can't be opened just isn't planned.
    }
  }

  const slots = fillWeek({
    shoots: [...ready.values()].map(({ project }) => ({ id: project.id, name: project.name, updatedAt: project.updatedAt })),
    calendar: calendar.posts,
    startsOn,
    platforms,
    ownHours: calendar.bestHours?.all,
    now: Date.now(),
  });
  if (ready.size === 0) {
    const approved = summaries.some((s) => !s.sample && s.drafts?.some((d) => d.kind === "carousel" && d.state === "approved"));
    return approved && maybe.length === 0
      ? stop("Every approved post is already planned")
      : stop("No approved posts are waiting", "Approve a shoot's social post and I'll find it a day.");
  }
  if (slots.length === 0) return stop(`Every day of the ${FILL_DAYS} already has a post planned`);
  setTask(job, look, { state: "done", label: `Found ${ready.size === 1 ? "1 approved post" : `${ready.size} approved posts`} to plan` });

  // Ask first while posting for you is on; otherwise each one is a reminder to share it yourself.
  const mode = DIRECT_POSTING ? "ask" : "hand";
  const placed: string[] = [];
  for (const slot of slots) {
    const { post, platforms: where } = ready.get(slot.shootId)!;
    const when = whenWords(slot.at);
    let ids: string[] = [];
    const task = addTask(job, `Planning ${slot.name} for ${when}`, {
      undo: async () => {
        for (const id of ids) await api(`/api/schedule/${id}`, { method: "DELETE" });
        return ids.length > 0;
      },
    });
    try {
      const before = new Set(calendar.posts.map((p) => p.id));
      const result = await scheduleSocialPost(slot.shootId, post, { platforms: where, at: slot.at, mode });
      calendar = { ...calendar, posts: result.posts };
      ids = result.posts.filter((p) => !before.has(p.id)).map((p) => p.id);
      setTask(job, task, { state: "done", label: `Planned ${slot.name} for ${when} on ${listed(where.map((p) => PLATFORM_NAMES[p]))}` });
      placed.push(`${slot.name} ${when}`);
    } catch (cause) {
      setTask(job, task, { state: "failed", label: `Couldn't plan ${slot.name}`, note: (cause as Error).message });
    }
  }
  if (placed.length) {
    const left = ready.size - slots.length;
    say(
      `Planned ${placed.length === 1 ? "1 post" : `${placed.length} posts`}. ` +
        (DIRECT_POSTING ? "I'll check with you before each one goes out." : "I'll remind you when each one is ready to share.") +
        (left > 0 ? ` ${left === 1 ? "1 more waits" : `${left} more wait`} for a free day.` : ""),
    );
  }
  return placed.length ? `put on the calendar: ${placed.join("; ")}` : "couldn't plan any posts";
}

/** "YYYY-MM-DD" for today, in this device's own calendar. */
function today(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

/**
 * The same job from a button (the Calendar's "Fill my week"), as its own
 * job on the board, starting today. No AI involved. Resolves once every post
 * is planned (or couldn't be).
 */
export async function runFillWeek(say: (line: string) => void): Promise<void> {
  const job = startJob("Fill my week");
  const done = await fillTheWeek(job, today(), say);
  const planned = done.startsWith("put on the calendar");
  endJob(job, planned ? "Your week is planned." : "Nothing planned.", !planned);
}
