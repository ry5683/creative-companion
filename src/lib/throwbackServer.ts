import { approvedPosts } from "./approved";
import { badRequest } from "./errors";
import { readSavedGallery } from "./gallery";
import { stageOf } from "./stage";
import { getStorage } from "./storage";
import { copyPhotos, createProject, getProject, updateProject } from "./store";
import { IDEAS_SHOWN, canThrowback, isSlowWeek, shotMonth, throwbackIdeas, throwbackPhotos, type ThrowbackIdea } from "./throwback";
import type { Project } from "./types";

/**
 * Throwbacks on the server (the rules are in lib/throwback.ts): whether this
 * is a slow week and which past shoots to offer, and making a throwback
 * from one of them. Used by /api/throwbacks.
 */

const WEEK = 7 * 24 * 60 * 60 * 1000;

/** Whether this week is slow, and the past shoots worth bringing back (at most three). */
export async function throwbackOffer(now = Date.now()): Promise<{ slow: boolean; ideas: ThrowbackIdea[] }> {
  const projects = await getStorage().listJson<Project>("projects");
  const waiting = projects.filter((p) => !p.sample && stageOf(p) === "drafts").length;
  const approvedThisWeek = projects
    .filter((p) => !p.sample)
    .flatMap(approvedPosts)
    .filter((post) => now - Date.parse(post.at) < WEEK).length;
  return { slow: isSlowWeek(waiting, approvedThisWeek), ideas: throwbackIdeas(projects, now).slice(0, IDEAS_SHOWN) };
}

/**
 * Makes a throwback from a past shoot: a new shoot, "Throwback: <name>",
 * with the same voice, details, notes, credits, client gallery link and
 * "OK to post?" answer, a social post to write, and its best photos for a
 * second look (lib/throwback.ts picks them). It isn't counted as a new shoot
 * on the plan: nothing new was shot.
 */
export async function makeThrowback(projectId: unknown, now = Date.now()): Promise<Project> {
  if (typeof projectId !== "string" || !projectId) throw badRequest("Say which shoot to bring back.");
  const from = await getProject(projectId);
  if (!canThrowback(from, now)) {
    throw badRequest(
      from.okToPost === "no" ? "The client asked not to post this shoot." : "That shoot can't be a throwback yet.",
      "NO_THROWBACK",
    );
  }
  const made = await createProject(`Throwback: ${from.name}`.slice(0, 120), from.creatorId);
  await updateProject(made.id, (p) => {
    p.throwbackOf = { projectId: from.id, name: from.name, when: shotMonth(from) };
    p.make = ["carousel"];
    p.details = structuredClone(from.details);
    p.notes = structuredClone(from.notes);
    if (from.namedPeople) p.namedPeople = structuredClone(from.namedPeople);
    if (from.credits?.length) p.credits = structuredClone(from.credits);
    const gallery = readSavedGallery(from.gallery);
    if (gallery) p.gallery = gallery;
    // What the client agreed to still holds: limits come along, and the writer and posting respect them.
    if (from.okToPost) p.okToPost = from.okToPost;
    if (from.postLimits?.length) p.postLimits = [...from.postLimits];
    if (from.postLimitNote) p.postLimitNote = from.postLimitNote;
  });
  return copyPhotos(from.id, made.id, throwbackPhotos(from));
}
