import { DEFAULT_CREATOR_ID, assertCreatorId, creatorKey, creatorOf, getCreator, removeFromRegistry } from "./creators";
import { AppError, badRequest } from "./errors";
import { forgetProjects, getLearning, mentionedProjects } from "./learning";
import { getStorage } from "./storage";
import { stopReviewLinks } from "./reviewServer";
import { forgetShootGroup } from "./shootGroups";
import { cancelProjectPosts } from "./social/publishServer";
import { deleteProject, getProject, listProjects } from "./store";

/**
 * Deleting things completely. A shoot's words live in two places: its
 * own project file and the creator's learning file (feedback events keep
 * the creator's comments and a snapshot of the draft). Deleting a shoot
 * has to clear both.
 */

/** True unless the project file is gone. A file that exists but cannot be read still counts. */
async function projectExists(id: string): Promise<boolean> {
  try {
    await getProject(id);
    return true;
  } catch (error) {
    return !(error instanceof AppError && error.status === 404);
  }
}

/**
 * Deletes a shoot and everything learned from it.
 *
 * The learning is cleared first and the project file second, so a failure
 * part-way leaves the project in place to delete again; the clearing is
 * safe to repeat. Each deletion also clears leftovers from shoots that
 * were deleted before this cleanup existed.
 */
export async function deleteProjectCompletely(id: string): Promise<void> {
  const project = await getProject(id);
  const creatorId = creatorOf(project);
  const removed = new Set([id]);
  for (const other of mentionedProjects(await getLearning(creatorId))) {
    if (other !== id && !(await projectExists(other))) removed.add(other);
  }
  await forgetProjects(creatorId, removed);
  // A client's review link stops working with the shoot (its photos are deleted anyway).
  await stopReviewLinks(id);
  // Its photos are about to go, so posts still waiting on the calendar can't go out.
  await cancelProjectPosts(id);
  await deleteProject(id);
  // It leaves its group too, so the group's count stays right.
  await forgetShootGroup(id);
}

/**
 * Deletes a creator: their brand voice, samples and everything learned.
 * The default studio cannot be deleted, and a creator who still has
 * shoots cannot be deleted, so no shoot is ever left without an owner
 * or removed as a side effect.
 */
export async function deleteCreator(id: string): Promise<void> {
  assertCreatorId(id);
  if (id === DEFAULT_CREATOR_ID) {
    throw badRequest("The studio itself cannot be deleted. Delete its shoots and forget its preferences instead.");
  }
  await getCreator(id);
  const owned = (await listProjects()).filter((p) => p.creatorId === id).length;
  if (owned > 0) {
    throw new AppError(
      409,
      "CREATOR_HAS_PROJECTS",
      `Delete this creator's ${owned === 1 ? "shoot" : `${owned} shoots`} first.`,
    );
  }
  // Files first, then the list entry: if removing the files fails, the
  // creator is still listed and can be deleted again.
  await getStorage().removeAll(creatorKey(id));
  await removeFromRegistry(id);
}
