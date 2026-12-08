import { randomUUID } from "node:crypto";
import { getProvider, type AIProvider } from "./ai/provider";
import { AppError, badRequest, notFound } from "./errors";
import { NOT_OK_MESSAGE, mayPost } from "./okToPost";
import { buildContext, buildLabels, SYSTEM_PROMPT } from "./prompts";
import { loadImages, parseJson, readPhotoLabels, withResults, writingStyle } from "./service";
import { getSettings } from "./settings";
import { buildWeekRulesSection } from "./writingRules";
import { DEFAULT_CREATOR_ID, creatorOf } from "./creators";
import { cancelWeekPosts } from "./social/publishServer";
import { getProject, updateProject } from "./store";
import type { Project, WeekPlan, WeekPost } from "./types";
import { CHANNEL_LIMIT, CHANNEL_NAMES, dayLabel, photoLimit, planSlots, weekChannels, type WeekSlot } from "./weekPlan";

/**
 * The week planner on the server: lays out the week (lib/weekPlan.ts),
 * asks the AI once for every post's angle, words and photos, and saves the
 * plan on the shoot. The photographer can then edit any post's words and
 * tick posts off as they go out.
 */

/** What each kind of channel is for, so the words fit where they go. */
const CHANNEL_HINTS: Record<WeekSlot["channel"], string> = {
  instagram: "Instagram feed post. The first lines must hook before \"more\" (about 125 characters).",
  facebook: "Facebook post: a little more conversational; friends and past clients read it.",
  x: "X post: one or two short sentences.",
  threads: "Threads post: casual, a sentence or three.",
  linkedin: "LinkedIn post: the working side of the shoot, for planners, venues and businesses. No slang.",
  bluesky: "Bluesky post: one or two short sentences.",
  pinterest: "Pinterest pin description: what the photo shows and who it's for, with the kind of shoot and place as plain search words. People find pins by searching, so no hashtags and no chatty opener.",
  google: "Google Business Profile update: two or three plain sentences for someone searching for a photographer nearby: what the shoot was and where. No hashtags.",
  tiktok: "TikTok caption for the written TikTok, or a second cut of it. Short; the video does the work.",
  blog: "A short line to share the blog post (its title is given above), to go with the link.",
};

/** The request for the week: the shoot, what is already written, and the slots to fill. */
export function buildWeekPrompt(project: Project, slots: WeekSlot[], startsOn: string): string {
  const labels = buildLabels(project);
  const label = new Map([...labels.photos].map(([l, id]) => [id, l]));
  const written: string[] = [];
  if (project.narrative?.text.trim()) written.push(`THE STORY OF THE SHOOT (approved by the photographer)\n${project.narrative.text.trim()}`);
  if (project.carousel?.postCaption.trim()) written.push(`THE MAIN SOCIAL POST'S CAPTION\n${project.carousel.postCaption.trim()}`);
  if (project.blog) written.push(`THE BLOG POST'S TITLE\n${project.blog.title}`);
  if (project.reel) written.push(`THE TIKTOK'S HOOK\n${project.reel.hook}`);
  const lines = slots.map((s) => {
    const photos = s.photoIds.map((id) => label.get(id)).filter(Boolean).join(", ");
    return `${s.label}. ${dayLabel(startsOn, s.day)}, ${s.time}, ${CHANNEL_NAMES[s.channel]} (at most ${CHANNEL_LIMIT[s.channel]} characters, up to ${photoLimit(s.channel)} photos). ${CHANNEL_HINTS[s.channel]} Suggested photos: ${photos || "none"}.`;
  });
  return `${buildContext(project)}

${written.join("\n\n")}

THE WEEK (one post per line, in the order they go out)
${lines.join("\n")}

TASK
Plan a week of posts from this one shoot, one for each line of THE WEEK. Each post needs:
- "angle": what this post is about, 2 to 6 words ("The first look", "Getting ready", "The venue at dusk"). Every post has its own angle; together they tell the shoot from several sides across the week rather than repeating the main post.
- "caption": the words to post, written for its channel and within its character limit. The first Instagram post is the main post: build it from THE MAIN SOCIAL POST'S CAPTION when there is one. Later posts are shorter and look at one part of the shoot each. Vary how posts open. The last post of the week may close the shoot with a short, plain line; never promise results.
- "photos": the labels of the photos for this post, in order, chosen to fit the angle. Keep the suggested photos unless others fit the angle better. After the main post, do not lead two posts with the same photo.

FORMAT
{"posts":[{"slot":"S1","angle":"...","caption":"...","photos":["P1"]}]}`;
}

const clean = (value: unknown, max: number) => (typeof value === "string" ? value.replace(/[ \t]+\n/g, "\n").trim().slice(0, max) : "");

/** Reads the AI's reply into posts, one per slot. Anything missing falls back to the planned slot. */
export function parseWeekReply(project: Project, raw: string, slots: WeekSlot[]): WeekPost[] {
  const reply = parseJson(raw);
  const entries = Array.isArray(reply.posts) ? reply.posts : [];
  const bySlot = new Map<string, Record<string, unknown>>();
  entries.forEach((entry, index) => {
    const e = (typeof entry === "object" && entry !== null ? entry : {}) as Record<string, unknown>;
    // The slot label, or failing that the position in the list.
    const named = typeof e.slot === "string" ? e.slot.trim() : "";
    const key = slots.some((s) => s.label === named) ? named : slots[index]?.label;
    if (key && !bySlot.has(key)) bySlot.set(key, e);
  });
  return slots.map((slot) => {
    const e = bySlot.get(slot.label) ?? {};
    const picked = readPhotoLabels(project, e.photos, photoLimit(slot.channel));
    return {
      id: randomUUID(),
      day: slot.day,
      time: slot.time,
      channel: slot.channel,
      angle: clean(e.angle, 80),
      caption: clean(e.caption, CHANNEL_LIMIT[slot.channel]),
      photoIds: picked.length ? picked : slot.photoIds,
    };
  });
}

/**
 * Makes (or remakes) the shoot's week plan, starting on `startsOn`
 * ("YYYY-MM-DD"), with one AI call. Needs the story of the shoot.
 */
export async function makeWeekPlan(projectId: string, startsOn: string, options: { provider?: AIProvider } = {}): Promise<Project> {
  const project = await getProject(projectId);
  if (!mayPost(project)) throw new AppError(409, "NOT_OK_TO_POST", NOT_OK_MESSAGE);
  if (!project.narrative?.text.trim() || !(project.carousel || project.blog || project.reel)) {
    throw badRequest("Write the shoot's posts first. The week is planned from them.", "NO_POST");
  }
  const settings = await getSettings();
  const channels = weekChannels(project, settings.platforms);
  const slots = planSlots(project, channels, startsOn);
  const provider = options.provider ?? (await getProvider());
  // Writing rules (Settings > Writing) only for posts in your own voice; they go last so they win.
  const rules = creatorOf(project) === DEFAULT_CREATOR_ID ? buildWeekRulesSection(settings.writing) : "";
  const style = [await withResults((await writingStyle(project, "carousel")).style, project, "carousel"), rules].filter(Boolean).join("\n\n");
  const base = buildWeekPrompt(project, slots, startsOn);
  const raw = await provider.complete({
    kind: "week",
    // Planning, not writing in their voice: medium thinking is plenty and costs less.
    effort: "medium",
    system: SYSTEM_PROMPT,
    user: style ? `${base}\n\n${style}` : base,
    images: await loadImages(project),
    project,
  });
  const plan: WeekPlan = {
    startsOn,
    posts: parseWeekReply(project, raw, slots),
    generatedAt: new Date().toISOString(),
    provider: provider.name,
  };
  const saved = await updateProject(projectId, (current) => {
    current.weekPlan = plan;
  });
  // The old week's posts on the calendar belonged to the old plan.
  await cancelWeekPosts(projectId);
  return saved;
}

/** Edits one post of the plan: its words, or whether it has gone out. */
export async function changeWeekPost(projectId: string, postId: string, change: { caption?: unknown; done?: unknown }): Promise<Project> {
  return updateProject(projectId, (project) => {
    const post = project.weekPlan?.posts.find((p) => p.id === postId);
    if (!post) throw notFound("That post");
    if (change.caption !== undefined) {
      if (typeof change.caption !== "string") throw badRequest("The words must be text.");
      post.caption = change.caption.slice(0, CHANNEL_LIMIT[post.channel]);
    }
    if (change.done !== undefined) post.done = change.done === true;
  });
}

/** Removes the shoot's week plan. */
export async function removeWeekPlan(projectId: string): Promise<Project> {
  const saved = await updateProject(projectId, (project) => {
    project.weekPlan = null;
  });
  await cancelWeekPosts(projectId);
  return saved;
}
