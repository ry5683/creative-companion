import path from "node:path";
import { randomUUID } from "node:crypto";
import { badRequest, notFound } from "./errors";
import { dataDir, getStorage } from "./storage";
import type { Creator, Project } from "./types";

/**
 * Creators are the people whose voice and preferences the companion learns.
 * Each has its own brand voice and its own learned preferences; nothing is
 * shared between them.
 *
 * The default creator ("studio") always exists and owns every project made
 * before creators were introduced, so existing data keeps working unchanged.
 */

export const DEFAULT_CREATOR_ID = "studio";

const ID_PATTERN = /^(studio|[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$/;

const DEFAULT_CREATOR: Creator = {
  id: DEFAULT_CREATOR_ID,
  name: "Your studio",
  fictional: false,
  createdAt: "1970-01-01T00:00:00.000Z",
};

const REGISTRY = "creators.json";

/** Checks a creator id ("studio" or a UUID) so it can be used in a storage key. Anything else is "not found". */
export function assertCreatorId(id: string): string {
  if (!ID_PATTERN.test(id)) throw notFound("Creator");
  return id;
}

/** The storage prefix for one creator's brand voice and learning data. */
export function creatorKey(id: string): string {
  return `creators/${assertCreatorId(id)}`;
}

/** Where that data sits on disk with local storage (tests and experiments). */
export function creatorDir(id: string): string {
  return path.join(dataDir(), creatorKey(id));
}

/** Whose shoot this is. Shoots with no creatorId belong to the default creator. */
export function creatorOf(project: Pick<Project, "creatorId">): string {
  return project.creatorId ?? DEFAULT_CREATOR_ID;
}

/** The saved list of creators (creators.json), without the built-in default. */
async function readRegistry(): Promise<Creator[]> {
  return (await getStorage().readJson<Creator[]>(REGISTRY)) ?? [];
}

/** Every creator, the default one first. */
export async function listCreators(): Promise<Creator[]> {
  const saved = await readRegistry();
  const custom = saved.find((c) => c.id === DEFAULT_CREATOR_ID);
  return [custom ?? DEFAULT_CREATOR, ...saved.filter((c) => c.id !== DEFAULT_CREATOR_ID)];
}

/** One creator. Throws "not found" when there is none. */
export async function getCreator(id: string): Promise<Creator> {
  assertCreatorId(id);
  const found = (await listCreators()).find((c) => c.id === id);
  if (!found) throw notFound("Creator");
  return found;
}

let queue: Promise<unknown> = Promise.resolve();

/**
 * Adds a creator: a client voice (`client: true`), or a testing profile,
 * which is fictional unless `fictional: false` is given.
 */
export function createCreator(input: { name: unknown; fictional?: unknown; client?: boolean }): Promise<Creator> {
  const name = typeof input.name === "string" ? input.name.trim().slice(0, 80) : "";
  if (!name) throw badRequest("Give the creator a name.");
  const next = queue.then(async () => {
    const saved = await readRegistry();
    const creator: Creator = {
      id: randomUUID(),
      name,
      fictional: input.client ? false : input.fictional !== false,
      ...(input.client ? { client: true } : {}),
      createdAt: new Date().toISOString(),
    };
    await getStorage().writeJson(REGISTRY, [...saved, creator]);
    return creator;
  });
  queue = next.catch(() => undefined);
  return next;
}

/** Takes a creator off the list. Their files are removed by the caller. */
export function removeFromRegistry(id: string): Promise<void> {
  const next = queue.then(async () => {
    const saved = await readRegistry();
    await getStorage().writeJson(REGISTRY, saved.filter((c) => c.id !== id));
  });
  queue = next.catch(() => undefined);
  return next;
}
