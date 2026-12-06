import type { DraftState, Project, ProjectSummary } from "./types";

/**
 * Where a shoot stands, worked out the same way on the server (the lists on
 * Home) and in the browser (the shoot page's "All done" moment). No server
 * imports, so the browser can use it too.
 */

const DRAFT_KINDS = ["carousel", "blog", "reel"] as const;

/**
 * The drafts a shoot is meant to end up with: what New shoot asked for
 * (`make`), or the social post and blog post for shoots from Lightroom and
 * Resolve, plus anything written on top of that (a reel script added later).
 */
function expectedDrafts(project: Pick<Project, "make" | "carousel" | "blog" | "reel">): (typeof DRAFT_KINDS)[number][] {
  const asked: readonly string[] = project.make?.length ? project.make : ["carousel", "blog"];
  return DRAFT_KINDS.filter((kind) => asked.includes(kind) || project[kind] != null);
}

/**
 * What is left to do on a shoot: drafts written but not approved yet, plus
 * drafts it should have that aren't written yet.
 */
export function draftsLeft(project: Pick<Project, "make" | "carousel" | "blog" | "reel">): number {
  return expectedDrafts(project).filter((kind) => !project[kind]?.approved).length;
}

/**
 * Where a shoot stands: no posts yet, posts to check, or done. Done means
 * every draft the shoot should have is written and approved: what New shoot
 * asked for, or the social post and blog post for exported shoots. A reel
 * script, once written, must be approved too.
 */
export function stageOf(project: Pick<Project, "make" | "carousel" | "blog" | "reel">): ProjectSummary["stage"] {
  if (DRAFT_KINDS.every((kind) => project[kind] == null)) return "start";
  return draftsLeft(project) === 0 ? "done" : "drafts";
}

/** Each draft a shoot should have, and where it stands: to check, to write, or approved. */
export function draftStates(project: Pick<Project, "make" | "carousel" | "blog" | "reel">): DraftState[] {
  return expectedDrafts(project).map((kind) => ({
    kind,
    state: project[kind] == null ? "write" : project[kind]!.approved ? "approved" : "check",
  }));
}
