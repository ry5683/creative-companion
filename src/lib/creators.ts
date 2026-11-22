import { promises as fs } from "node:fs";
import path from "node:path";
import { randomUUID } from "node:crypto";
import { badRequest, notFound } from "./errors";
import { dataDir, writeJsonAtomic } from "./store";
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

const registryFile = () => path.join(dataDir(), "creators.json");

export function assertCreatorId(id: string): string {
  if (!ID_PATTERN.test(id)) throw notFound("Creator");
  return id;
}

/** The folder for one creator's learning data. */
export function creatorDir(id: string): string {
  return path.join(dataDir(), "creators", assertCreatorId(id));
}

export function creatorOf(project: Pick<Project, "creatorId">): string {
  return project.creatorId ?? DEFAULT_CREATOR_ID;
}

async function readRegistry(): Promise<Creator[]> {
  try {
    return JSON.parse(await fs.readFile(registryFile(), "utf8")) as Creator[];
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return [];
    throw error;
  }
}

export async function listCreators(): Promise<Creator[]> {
  const saved = await readRegistry();
  const custom = saved.find((c) => c.id === DEFAULT_CREATOR_ID);
  return [custom ?? DEFAULT_CREATOR, ...saved.filter((c) => c.id !== DEFAULT_CREATOR_ID)];
}

export async function getCreator(id: string): Promise<Creator> {
  assertCreatorId(id);
  const found = (await listCreators()).find((c) => c.id === id);
  if (!found) throw notFound("Creator");
  return found;
}

let queue: Promise<unknown> = Promise.resolve();

export function createCreator(input: { name: unknown; fictional?: unknown }): Promise<Creator> {
  const name = typeof input.name === "string" ? input.name.trim().slice(0, 80) : "";
  if (!name) throw badRequest("Give the creator a name.");
  const next = queue.then(async () => {
    const saved = await readRegistry();
    const creator: Creator = {
      id: randomUUID(),
      name,
      fictional: input.fictional !== false,
      createdAt: new Date().toISOString(),
    };
    await writeJsonAtomic(registryFile(), [...saved, creator]);
    return creator;
  });
  queue = next.catch(() => undefined);
  return next;
}

/** Takes a creator off the list. Their files are removed by the caller. */
export function removeFromRegistry(id: string): Promise<void> {
  const next = queue.then(async () => {
    const saved = await readRegistry();
    await writeJsonAtomic(registryFile(), saved.filter((c) => c.id !== id));
  });
  queue = next.catch(() => undefined);
  return next;
}
