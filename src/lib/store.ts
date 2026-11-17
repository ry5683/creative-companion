import { promises as fs } from "node:fs";
import path from "node:path";
import { randomUUID } from "node:crypto";
import { badRequest, notFound } from "./errors";
import type { Photo, Project, ProjectSummary } from "./types";

/**
 * Local, single-user storage: one JSON file per project plus a folder of
 * uploaded photos. Everything lives under a git-ignored data directory.
 * This file is the only place that knows how projects are persisted.
 */

const ID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

const EXTENSIONS: Record<string, string> = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
};

export const MAX_PHOTOS = 12;
export const MAX_PHOTO_BYTES = 5 * 1024 * 1024;

export function dataDir(): string {
  return path.resolve(/* turbopackIgnore: true */ process.env.CC_DATA_DIR ?? "data");
}

function assertId(id: string, what: string): void {
  if (!ID_PATTERN.test(id)) throw notFound(what);
}

function projectFile(id: string): string {
  assertId(id, "Project");
  return path.join(dataDir(), "projects", `${id}.json`);
}

function photoDir(projectId: string): string {
  assertId(projectId, "Project");
  return path.join(dataDir(), "uploads", projectId);
}

export async function writeJsonAtomic(file: string, value: unknown): Promise<void> {
  await fs.mkdir(path.dirname(file), { recursive: true });
  const temp = `${file}.${randomUUID()}.tmp`;
  await fs.writeFile(temp, JSON.stringify(value, null, 2), "utf8");
  await fs.rename(temp, file);
}

export async function listProjects(): Promise<ProjectSummary[]> {
  const dir = path.join(dataDir(), "projects");
  let names: string[];
  try {
    names = await fs.readdir(dir);
  } catch {
    return [];
  }
  const summaries: ProjectSummary[] = [];
  for (const name of names) {
    if (!name.endsWith(".json")) continue;
    try {
      const project = JSON.parse(
        await fs.readFile(path.join(dir, name), "utf8"),
      ) as Project;
      summaries.push({
        id: project.id,
        name: project.name,
        updatedAt: project.updatedAt,
        photoCount: project.photos.length,
        creatorId: project.creatorId ?? "studio",
      });
    } catch {
      // Skip unreadable files so one bad file cannot hide the others.
    }
  }
  return summaries.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
}

export async function getProject(id: string): Promise<Project> {
  try {
    return JSON.parse(await fs.readFile(projectFile(id), "utf8")) as Project;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") {
      throw notFound("Project");
    }
    throw error;
  }
}

export async function createProject(name: string, creatorId?: string): Promise<Project> {
  const trimmed = name.trim();
  if (!trimmed) throw badRequest("Give the project a name.");
  const now = new Date().toISOString();
  const project: Project = {
    id: randomUUID(),
    name: trimmed.slice(0, 120),
    createdAt: now,
    updatedAt: now,
    details: [],
    notes: [],
    photos: [],
    narrative: null,
    carousel: null,
    blog: null,
    ...(creatorId && creatorId !== "studio" ? { creatorId } : {}),
  };
  await writeJsonAtomic(projectFile(project.id), project);
  return project;
}

// One queue per project so two overlapping saves cannot interleave.
const queues = new Map<string, Promise<unknown>>();

export async function updateProject(
  id: string,
  change: (project: Project) => void | Promise<void>,
): Promise<Project> {
  const previous = queues.get(id) ?? Promise.resolve();
  const next = previous
    .catch(() => undefined)
    .then(async () => {
      const project = await getProject(id);
      await change(project);
      project.updatedAt = new Date().toISOString();
      await writeJsonAtomic(projectFile(id), project);
      return project;
    });
  queues.set(id, next);
  try {
    return await next;
  } finally {
    if (queues.get(id) === next) queues.delete(id);
  }
}

export async function deleteProject(id: string): Promise<void> {
  await getProject(id);
  await fs.rm(projectFile(id), { force: true });
  await fs.rm(photoDir(id), { recursive: true, force: true });
}

export async function addPhoto(
  projectId: string,
  file: { bytes: Buffer; mimeType: string; originalName: string },
): Promise<Project> {
  const extension = EXTENSIONS[file.mimeType];
  if (!extension) throw badRequest("Photos must be JPEG, PNG or WebP.");
  if (file.bytes.length === 0) throw badRequest("That file is empty.");
  if (file.bytes.length > MAX_PHOTO_BYTES) {
    throw badRequest("That photo is larger than 5 MB after resizing.");
  }
  const id = randomUUID();
  const fileName = `${id}.${extension}`;
  return updateProject(projectId, async (project) => {
    if (project.photos.length >= MAX_PHOTOS) {
      throw badRequest(`A project can hold up to ${MAX_PHOTOS} photos.`);
    }
    await fs.mkdir(photoDir(projectId), { recursive: true });
    await fs.writeFile(path.join(photoDir(projectId), fileName), file.bytes);
    const photo: Photo = {
      id,
      fileName,
      originalName: path.basename(file.originalName).slice(0, 200),
      mimeType: file.mimeType,
      description: "",
      source: "manual",
      addedAt: new Date().toISOString(),
    };
    project.photos.push(photo);
  });
}

export async function readPhoto(
  projectId: string,
  photoId: string,
): Promise<{ bytes: Buffer; photo: Photo }> {
  const project = await getProject(projectId);
  const photo = project.photos.find((p) => p.id === photoId);
  if (!photo) throw notFound("Photo");
  const bytes = await fs.readFile(path.join(photoDir(projectId), photo.fileName));
  return { bytes, photo };
}

export async function removePhoto(
  projectId: string,
  photoId: string,
): Promise<Project> {
  return updateProject(projectId, async (project) => {
    const photo = project.photos.find((p) => p.id === photoId);
    if (!photo) throw notFound("Photo");
    project.photos = project.photos.filter((p) => p.id !== photoId);
    if (project.carousel) {
      for (const slide of project.carousel.slides) {
        if (slide.photoId === photoId) slide.photoId = null;
      }
    }
    await fs.rm(path.join(photoDir(projectId), photo.fileName), { force: true });
  });
}
