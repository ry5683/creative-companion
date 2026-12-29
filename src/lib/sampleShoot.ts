import { deleteProjectCompletely } from "./deletion";
import { AppError } from "./errors";
import { getStorage } from "./storage";
import { getProject } from "./store";
import type { Project } from "./types";

/**
 * Sample shoots left over from the first guided tour. That tour made one in
 * the person's account (marked `sample: true`) and deleted it at the end;
 * today's tour (public/tour) makes none. One can still be there if the tab
 * was closed part-way, so this file keeps the rules for it:
 *
 * - The tour deletes it on the next visit (tidyOldSample() in
 *   components/Walkthrough.tsx, through DELETE /api/projects/sample).
 * - Until then it never teaches the companion, never counts, and never
 *   reaches the AI: asked-for requests are refused with a friendly line
 *   (`refuseOnSample`), background ones do nothing (`quietOnSample`).
 */

/** Every sample shoot in this account. */
async function sampleIds(): Promise<string[]> {
  const projects = await getStorage().listJson<Project>("projects");
  return projects.filter((project) => project?.sample === true && typeof project.id === "string").map((project) => project.id);
}

/**
 * Deletes the sample shoot `id`, or every sample shoot when no id is given.
 * Only ever a sample: any other shoot's id is ignored. Returns how many went.
 */
export async function deleteSampleShoots(id?: string): Promise<number> {
  const ids = id ? (await sampleIds()).filter((one) => one === id) : await sampleIds();
  for (const one of ids) await deleteProjectCompletely(one);
  return ids.length;
}

/** True for the tour's sample shoot. */
export const isSample = (project: Pick<Project, "sample">): boolean => project.sample === true;

/** What he says when asked to write on the sample shoot. */
export const SAMPLE_REFUSED =
  "This is the sample shoot from the tour, so I don't write or rewrite anything here. Make a shoot of your own and I'll write it in your voice.";

/** Refuses an AI request (or anything that would teach him) on the sample shoot. */
export async function refuseOnSample(projectId: string): Promise<void> {
  if (isSample(await getProject(projectId))) throw new AppError(409, "SAMPLE_SHOOT", SAMPLE_REFUSED);
}

/** The sample shoot as it is, for background requests that would otherwise ask the AI; null for any other shoot. */
export async function quietOnSample(projectId: string): Promise<Project | null> {
  const project = await getProject(projectId);
  return isSample(project) ? project : null;
}
