import { currentPlan, requireFeature } from "./billing/plan";
import { createCreator, getCreator, listCreators } from "./creators";
import { AppError, badRequest } from "./errors";
import type { Creator, Project } from "./types";

/**
 * Client voices (Studio). A photographer who posts for a client, on the
 * client's own channels, wants the posts to sound like the client, not like
 * them. Each client voice is a creator (lib/creators.ts) marked `client`,
 * with its own brand voice and its own learning, kept apart from the
 * photographer's: feedback on a client's shoot teaches only that client's
 * voice. It's taught on Teach me, like the photographer's own.
 */

/** Names compare without case or extra spaces, so "Juniper & Vale" finds "juniper  & vale". */
function sameName(a: string, b: string): boolean {
  const norm = (s: string) => s.trim().replace(/\s+/g, " ").toLowerCase();
  return norm(a) === norm(b);
}

/** Every client voice, oldest first. */
export async function listClientVoices(): Promise<Creator[]> {
  return (await listCreators()).filter((c) => c.client === true);
}

/** Adds a client voice, if the plan has room for another. Returns the one already there for the same name. */
export async function addClientVoice(name: unknown): Promise<Creator> {
  const clean = typeof name === "string" ? name.trim().replace(/\s+/g, " ").slice(0, 80) : "";
  if (!clean) throw badRequest("Give the client a name.");
  const plan = await currentPlan();
  await requireFeature("clientVoices", plan.plan);
  const voices = await listClientVoices();
  const existing = voices.find((c) => sameName(c.name, clean));
  if (existing) return existing;
  if (voices.length >= plan.clientVoices) {
    throw new AppError(
      409,
      "CLIENT_VOICE_LIMIT",
      `That's ${plan.clientVoices} client voices, the most your plan holds. Remove one you no longer need on Teach me, then add this one.`,
    );
  }
  return createCreator({ name: clean, client: true });
}

/** Refuses writing for a client voice's shoot once the plan no longer has client voices. */
export async function checkVoiceOf(project: Pick<Project, "creatorId">): Promise<void> {
  if (!project.creatorId || project.creatorId === "studio") return;
  const creator = await getCreator(project.creatorId).catch(() => null);
  if (creator?.client) await requireFeature("clientVoices");
}

/**
 * For a client voice's shoot, the line that tells the AI whose account the
 * posts go on. Empty for the photographer's own voice, so their requests
 * are exactly as before.
 */
export async function whoseAccountSection(creatorId: string): Promise<string> {
  if (creatorId === "studio") return "";
  const creator = await getCreator(creatorId).catch(() => null);
  if (!creator?.client) return "";
  return [
    `WHOSE ACCOUNT: These posts go on ${creator.name}'s own accounts, not the photographer's.`,
    `Write as ${creator.name} would, in their voice (described below when known).`,
    "The photographer is someone they worked with: mention them only if the notes do, and never speak as them.",
  ].join(" ");
}
