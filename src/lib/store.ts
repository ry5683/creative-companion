/*
 * Reads and saves shoots: every shoot, photo and draft goes through here, so if
 * this breaks, nothing loads or saves.
 *
 * It decides what is saved, not where. Where is storage.ts: Supabase on the live
 * site (supabaseStorage.ts), or a folder on your own computer.
 */

import path from "node:path";
import { randomUUID } from "node:crypto";
import { badRequest, notFound } from "./errors";
import { getStorage } from "./storage";
import { PLAYABLE_CONVERTER, type Photo, type Project, type ProjectSummary } from "./types";
import { checkDeclaredSize, MAX_ORIGINAL_BYTES, ORIGINAL_TYPES, originalType } from "./uploads";
import type { UploadTarget } from "./storage";
import { activeSession } from "./sessionView";
import { draftStates, draftsLeft, stageOf } from "./stage";
import { readyCard, writingNow, type ReadyCard } from "./exportReady";

export { dataDir, writeJsonAtomic } from "./storage";

/**
 * Projects and their photos: one JSON document per project plus its
 * uploaded photos, kept through the storage interface (./storage). Locally
 * that is a git-ignored data folder.
 */

const ID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

const EXTENSIONS: Record<string, string> = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
};

/** The most photos one shoot can hold. components/sections.tsx repeats this number for the browser. */
export const MAX_PHOTOS = 12;
/** Lightroom catalog ids are UUID-like; anything else is refused. */
const LR_ID = /^[A-Za-z0-9-]{1,64}$/;
/** The largest photo the app stores for showing on screen (the browser resizes photos first). */
export const MAX_PHOTO_BYTES = 5 * 1024 * 1024;
/** Thumbnails are small JPEGs made in the browser, for showing photos on screen. */
export const MAX_THUMB_BYTES = 300 * 1024;

/** Ids are UUIDs made by the app. Anything else is treated as "not found", so an id can never point outside the data folder. */
function assertId(id: string, what: string): void {
  if (!ID_PATTERN.test(id)) throw notFound(what);
}

/** Where a shoot's JSON document is kept. */
function projectKey(id: string): string {
  assertId(id, "Project");
  return `projects/${id}.json`;
}

/** The folder that holds a shoot's photos (and their thumbnails and originals). */
function photoPrefix(projectId: string): string {
  assertId(projectId, "Project");
  return `uploads/${projectId}`;
}

/** One shoot as a short summary: its name, stage, cover photo and where it came from. */
function summarize(project: Project): ProjectSummary {
  return {
    id: project.id,
    name: project.name,
    updatedAt: project.updatedAt,
    photoCount: project.photos.length,
    creatorId: project.creatorId ?? "studio",
    ...(project.photos[0] ? { coverPhotoId: project.photos[0].id } : {}),
    photoIds: project.photos.slice(0, 4).map((photo) => photo.id),
    source: project.sessions?.length ? (project.sessions.at(-1)?.source ?? "lightroom") : "upload",
    waitingCount: draftsLeft(project),
    stage: stageOf(project),
    drafts: draftStates(project),
    draftCount: [project.carousel, project.blog, project.reel].filter(Boolean).length,
    ...(activeSession(project) ? { connected: true } : {}),
    ...(project.sample ? { sample: true } : {}),
    ...(writingNow(project.autoDraft) ? { writing: true } : {}),
    ...readyField(project),
  };
}

/**
 * Every shoot in full with its summary, most recently changed first, in one
 * read. Use this instead of listProjects() plus getProject() for each one,
 * which asks the database again for every shoot.
 */
export async function listFullProjects(): Promise<{ project: Project; summary: ProjectSummary }[]> {
  const found: { project: Project; summary: ProjectSummary }[] = [];
  for (const project of await getStorage().listJson<Project>("projects")) {
    try {
      found.push({ project, summary: summarize(project) });
    } catch {
      // Skip malformed documents so one bad project cannot hide the others.
    }
  }
  return found.sort((a, b) => b.summary.updatedAt.localeCompare(a.summary.updatedAt));
}

/** Every shoot as a short summary, most recently changed first. */
export async function listProjects(): Promise<ProjectSummary[]> {
  return (await listFullProjects()).map(({ summary }) => summary);
}

/** Home's "ready for your yes" card, when the companion finished this export's posts (lib/exportReady.ts). */
function readyField(project: Project): { ready?: ReadyCard } {
  const ready = readyCard(project);
  return ready ? { ready } : {};
}

/** One shoot in full. Throws "not found" when there is none. */
export async function getProject(id: string): Promise<Project> {
  const project = await getStorage().readJson<Project>(projectKey(id));
  if (!project) throw notFound("Project");
  return project;
}

/** Makes an empty shoot with a name and saves it. Shoots of the default creator ("studio") leave creatorId out. */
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
    reel: null,
    ...(creatorId && creatorId !== "studio" ? { creatorId } : {}),
  };
  await getStorage().writeJson(projectKey(project.id), project);
  return project;
}

// One queue per project so two overlapping saves cannot interleave.
const queues = new Map<string, Promise<unknown>>();

/**
 * Changes a shoot and saves it. Every change to a shoot goes through here.
 * `change` edits the shoot in place; changes to the same shoot run one after another, never at the same time.
 */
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
      await getStorage().writeJson(projectKey(id), project);
      return project;
    });
  queues.set(id, next);
  try {
    return await next;
  } finally {
    if (queues.get(id) === next) queues.delete(id);
  }
}

/** Deletes the shoot's document, photos and post kit. To also erase what was learned from it, use deleteProjectCompletely in deletion.ts. */
export async function deleteProject(id: string): Promise<void> {
  await getProject(id);
  await getStorage().remove(projectKey(id));
  await getStorage().removeAll(photoPrefix(id));
  await getStorage().removeKit(id);
}

const PNG_SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

/**
 * What an image really is, read from its first bytes rather than from the
 * type or name it was sent with, or null when it is not JPEG, PNG or WebP.
 * Stops a page or script from being stored, and later served, as a "photo".
 */
export function imageTypeOf(bytes: Buffer): string | null {
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return "image/jpeg";
  if (bytes.length >= 8 && bytes.subarray(0, 8).equals(PNG_SIGNATURE)) return "image/png";
  if (bytes.length >= 12 && bytes.toString("latin1", 0, 4) === "RIFF" && bytes.toString("latin1", 8, 12) === "WEBP") {
    return "image/webp";
  }
  return null;
}

/**
 * Adds a photo (and its thumbnail) to a shoot after checking its real file type and size.
 * A photo from Lightroom that was already added (same lrId) is skipped.
 */
export async function addPhoto(
  projectId: string,
  file: { bytes: Buffer; mimeType: string; originalName: string },
  thumb?: { bytes: Buffer; mimeType: string },
  /** Lightroom's id for the photo: a second upload of the same photo is ignored. */
  lrId?: string,
  meta?: { mediaKind?: "image" | "video"; durationSeconds?: number; videoTranscript?: string },
): Promise<Project> {
  const extension = EXTENSIONS[file.mimeType];
  if (!extension) throw badRequest("Photos must be JPEG, PNG or WebP.");
  if (file.bytes.length === 0) throw badRequest("That file is empty.");
  if (file.bytes.length > MAX_PHOTO_BYTES) {
    throw badRequest("That photo is larger than 5 MB after resizing.");
  }
  if (imageTypeOf(file.bytes) !== file.mimeType) throw badRequest("That file is not a JPEG, PNG or WebP photo.");
  if (thumb) {
    if (thumb.mimeType !== "image/jpeg") throw badRequest("Thumbnails must be JPEG.");
    if (thumb.bytes.length === 0 || thumb.bytes.length > MAX_THUMB_BYTES) {
      throw badRequest("That thumbnail is too large.");
    }
    if (imageTypeOf(thumb.bytes) !== "image/jpeg") throw badRequest("Thumbnails must be JPEG.");
  }
  const id = randomUUID();
  const fileName = `${id}.${extension}`;
  if (lrId !== undefined && !LR_ID.test(lrId)) throw badRequest("That Lightroom photo id is not valid.");
  const existing = lrId ? (await getProject(projectId)).photos.find((p) => p.lrId === lrId) : undefined;
  if (existing) return getProject(projectId);
  return updateProject(projectId, async (project) => {
    if (lrId && project.photos.some((p) => p.lrId === lrId)) return;
    if (project.photos.length >= MAX_PHOTOS) {
      throw badRequest(`A project can hold up to ${MAX_PHOTOS} photos.`);
    }
    await getStorage().writeBlob(`${photoPrefix(projectId)}/${fileName}`, file.bytes, file.mimeType);
    if (thumb) await getStorage().writeBlob(thumbKey(projectId, id), thumb.bytes, thumb.mimeType);
    const photo: Photo = {
      id,
      fileName,
      originalName: path.basename(file.originalName).slice(0, 200),
      mimeType: file.mimeType,
      description: "",
      source: "manual",
      addedAt: new Date().toISOString(),
      ...(meta?.mediaKind ? { mediaKind: meta.mediaKind } : {}),
      ...(typeof meta?.durationSeconds === "number" && Number.isFinite(meta.durationSeconds)
        ? { durationSeconds: Math.round(meta.durationSeconds) }
        : {}),
      ...(meta?.videoTranscript ? { videoTranscript: meta.videoTranscript.slice(0, 8000) } : {}),
      ...(thumb ? { hasThumb: true } : {}),
      ...(lrId ? { lrId } : {}),
    };
    project.photos.push(photo);
  });
}

/**
 * The thumbnail's name comes from the photo id, never from the document, so
 * an edited document cannot point it at another file.
 */
function thumbKey(projectId: string, photoId: string): string {
  assertId(photoId, "Photo");
  return `${photoPrefix(projectId)}/${photoId}-thumb.jpg`;
}

/**
 * Where a photo prepared for posting is kept (cropped to the post's frame
 * by the browser), so a platform can fetch it when the post goes out.
 * Deleted with the shoot.
 */
export function outgoingPhotoKey(projectId: string, id: string): string {
  assertId(id, "Photo");
  return `${photoPrefix(projectId)}/out/${id}.jpg`;
}

/** Where a photo's full-size file is stored. */
export function photoKey(projectId: string, photo: Photo): string {
  return `${photoPrefix(projectId)}/${photo.fileName}`;
}

/**
 * Reads a photo. With size "thumb", returns its thumbnail when it has one
 * (photos added before thumbnails existed do not) and the full photo otherwise.
 */
export async function readPhoto(
  projectId: string,
  photoId: string,
  size: "full" | "thumb" = "full",
): Promise<{ bytes: Buffer; photo: Photo; mimeType: string }> {
  const project = await getProject(projectId);
  const photo = project.photos.find((p) => p.id === photoId);
  if (!photo) throw notFound("Photo");
  if (size === "thumb" && photo.hasThumb) {
    const thumb = await getStorage().readBlob(thumbKey(projectId, photo.id));
    if (thumb) return { bytes: thumb, photo, mimeType: "image/jpeg" };
  }
  const bytes = await getStorage().readBlob(photoKey(projectId, photo));
  if (!bytes) throw notFound("Photo");
  return { bytes, photo, mimeType: photo.mimeType };
}

/** Removes a photo and its files, and clears it from any carousel slide, TikTok beat or cover that used it. */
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
    if (project.reel) {
      for (const shot of project.reel.shots) {
        if (shot.photoId === photoId) shot.photoId = null;
      }
      if (project.reel.coverPhotoId === photoId) delete project.reel.coverPhotoId;
    }
    await getStorage().remove(`${photoPrefix(projectId)}/${photo.fileName}`);
    if (photo.hasThumb) await getStorage().remove(thumbKey(projectId, photo.id));
    if (photo.original) await getStorage().remove(originalKey(projectId, photo.id, photo.original.mimeType));
    if (photo.playable && "bytes" in photo.playable) await getStorage().remove(playableKey(projectId, photo.id));
  });
}

/** Originals larger than this stay behind when photos are copied (a throwback still has the working copy). */
const MAX_COPIED_ORIGINAL_BYTES = 30 * 1024 * 1024;

/**
 * Copies photos from one shoot to another (a throwback, lib/throwbackServer.ts):
 * the working copy, its thumbnail and, when not too large, the original, with
 * the photographer's descriptions. Each copy gets its own id and files, so
 * deleting either shoot never touches the other. Videos are not copied.
 */
export async function copyPhotos(fromId: string, toId: string, photoIds: string[]): Promise<Project> {
  const from = await getProject(fromId);
  const room = MAX_PHOTOS - (await getProject(toId)).photos.length;
  const storage = getStorage();
  const copies: Photo[] = [];
  for (const photoId of photoIds.slice(0, Math.max(0, room))) {
    const photo = from.photos.find((p) => p.id === photoId && p.mediaKind !== "video");
    if (!photo) continue;
    const bytes = await storage.readBlob(photoKey(fromId, photo));
    if (!bytes) continue;
    const id = randomUUID();
    const fileName = `${id}${path.extname(photo.fileName)}`;
    await storage.writeBlob(`${photoPrefix(toId)}/${fileName}`, bytes, photo.mimeType);
    const thumb = photo.hasThumb ? await storage.readBlob(thumbKey(fromId, photo.id)) : null;
    if (thumb) await storage.writeBlob(thumbKey(toId, id), thumb, "image/jpeg");
    let original: Photo["original"];
    if (photo.original && photo.original.bytes <= MAX_COPIED_ORIGINAL_BYTES) {
      const raw = await storage.readBlob(originalKey(fromId, photo.id, photo.original.mimeType));
      if (raw) {
        await storage.writeBlob(originalKey(toId, id, photo.original.mimeType), raw, photo.original.mimeType);
        original = { ...photo.original };
      }
    }
    copies.push({
      id,
      fileName,
      originalName: photo.originalName,
      mimeType: photo.mimeType,
      description: photo.description,
      source: photo.source,
      addedAt: new Date().toISOString(),
      ...(thumb ? { hasThumb: true } : {}),
      ...(original ? { original } : {}),
      ...(photo.descriptionFrom ? { descriptionFrom: photo.descriptionFrom } : {}),
    });
  }
  return updateProject(toId, (project) => {
    project.photos.push(...copies);
  });
}

/* -------------------------------------------------------------- originals */

/**
 * Where a photo's original is kept. Like the thumbnail, the name comes from
 * the photo id and an extension from a fixed list, never from the document.
 */
function originalKey(projectId: string, photoId: string, mimeType: string): string {
  assertId(photoId, "Photo");
  const extension = ORIGINAL_TYPES[mimeType];
  if (!extension) throw badRequest("That kind of file can't be kept.");
  return `${photoPrefix(projectId)}/${photoId}-original.${extension}`;
}

/** One photo of a shoot. Throws "not found" when there is none. */
async function photoOf(projectId: string, photoId: string): Promise<Photo> {
  const photo = (await getProject(projectId)).photos.find((p) => p.id === photoId);
  if (!photo) throw notFound("Photo");
  return photo;
}

/**
 * Starts keeping a photo or video's original: says where the browser should send it.
 * Nothing is recorded until finishOriginal() finds it there.
 */
export async function startOriginal(
  projectId: string,
  photoId: string,
  file: { name: unknown; type: unknown; size: unknown },
): Promise<{ target: UploadTarget; mimeType: string }> {
  const name = typeof file.name === "string" ? file.name : "";
  const mimeType = originalType(name, typeof file.type === "string" ? file.type : "");
  if (!mimeType) {
    throw badRequest("Originals can be photos (JPEG, PNG, WebP, HEIC, DNG) or camera/phone videos.");
  }
  checkDeclaredSize(file.size, MAX_ORIGINAL_BYTES);
  await photoOf(projectId, photoId);
  const target = await getStorage().uploadTarget(originalKey(projectId, photoId, mimeType), mimeType);
  return { target, mimeType };
}

/** Records an original once it is in storage. Replaces an earlier one of another type. */
export async function finishOriginal(
  projectId: string,
  photoId: string,
  file: { name: unknown; type: unknown },
): Promise<Project> {
  const name = typeof file.name === "string" ? file.name : "";
  const mimeType = originalType(name, typeof file.type === "string" ? file.type : "");
  if (!mimeType) throw badRequest("That kind of file can't be kept.");
  const key = originalKey(projectId, photoId, mimeType);
  const bytes = await getStorage().blobSize(key);
  if (bytes === null || bytes === 0) throw badRequest("The original didn't arrive. Try adding the file again.");
  let stale = null as string | null;
  let stalePlayable = false;
  let gone = false;
  const project = await updateProject(projectId, async (project) => {
    const photo = project.photos.find((p) => p.id === photoId);
    if (!photo) {
      gone = true;
      throw notFound("Photo");
    }
    if (photo.original && photo.original.mimeType !== mimeType) stale = originalKey(projectId, photoId, photo.original.mimeType);
    photo.original = { mimeType, bytes, name: path.basename(name || photo.originalName).slice(0, 200) };
    // A new original needs its own playable copy.
    if (photo.playable) {
      if ("bytes" in photo.playable) stalePlayable = true;
      delete photo.playable;
    }
    if (mimeType.startsWith("video/") || mimeType === "application/mxf") photo.mediaKind = "video";
  }).catch(async (error: unknown) => {
    // The photo was removed while its original was on the way: don't leave the file behind.
    if (gone) await getStorage().remove(key);
    throw error;
  });
  if (stale) await getStorage().remove(stale);
  if (stalePlayable) await getStorage().remove(playableKey(projectId, photoId));
  return project;
}

/** Updates a video's extracted poster, thumbnail, duration, and transcript after server processing. */
export async function updateVideoMedia(
  projectId: string,
  photoId: string,
  update: {
    poster?: Buffer;
    thumb?: Buffer;
    durationSeconds?: number;
    transcript?: string;
  },
): Promise<Project> {
  const project = await getProject(projectId);
  const photo = project.photos.find((p) => p.id === photoId);
  if (!photo) throw notFound("Photo");
  if (update.poster && update.poster.length > 0 && update.poster.length <= MAX_PHOTO_BYTES) {
    await getStorage().writeBlob(photoKey(projectId, photo), update.poster, "image/jpeg");
  }
  if (update.thumb && update.thumb.length > 0 && update.thumb.length <= MAX_THUMB_BYTES) {
    await getStorage().writeBlob(thumbKey(projectId, photoId), update.thumb, "image/jpeg");
  }
  return updateProject(projectId, (p) => {
    const target = p.photos.find((item) => item.id === photoId);
    if (!target) return;
    target.mediaKind = "video";
    if (update.thumb) target.hasThumb = true;
    if (typeof update.durationSeconds === "number" && Number.isFinite(update.durationSeconds)) {
      target.durationSeconds = Math.round(update.durationSeconds);
    }
    if (update.transcript && update.transcript.trim()) {
      target.videoTranscript = update.transcript.trim().slice(0, 8000);
    }
  });
}

/**
 * A photo or video's original: a short-lived link when storage can give
 * one (hosted, where files are too big to pass through a response), else
 * the bytes themselves. Pass `{ inline: true }` for in-browser `<video>`
 * playback (omits forced-download disposition so streaming/seeking works).
 */
export async function readOriginal(
  projectId: string,
  photoId: string,
  options?: { inline?: boolean },
): Promise<{ link: string } | { bytes: Buffer; mimeType: string; name: string }> {
  const photo = await photoOf(projectId, photoId);
  if (!photo.original) throw notFound("Original");
  const key = originalKey(projectId, photoId, photo.original.mimeType);
  const link = await getStorage().blobLink(key, 300, options?.inline ? undefined : photo.original.name);
  if (link) return { link };
  const bytes = await getStorage().readBlob(key);
  if (!bytes) throw notFound("Original");
  return { bytes, mimeType: photo.original.mimeType, name: photo.original.name };
}

/** Photo types every browser shows as they are. */
const SHOWABLE_IMAGES = new Set(["image/jpeg", "image/png", "image/webp", "image/avif", "image/gif"]);
/** Bigger originals stay off the preview screens (a phone would load them all). */
const MAX_DISPLAY_ORIGINAL_BYTES = 20 * 1024 * 1024;

/**
 * The sharpest version of a photo for the post previews: the untouched
 * original when the browser can show it as it is (JPEG, PNG, WebP, AVIF,
 * GIF, up to 20 MB), else null (HEIC, RAW, TIFF, videos), and the 1568 px
 * working copy is used instead.
 */
export async function readDisplayOriginal(
  projectId: string,
  photoId: string,
): Promise<{ link: string } | { bytes: Buffer; mimeType: string; name: string } | null> {
  const photo = await photoOf(projectId, photoId);
  const original = photo.original;
  if (!original || photo.mediaKind === "video") return null;
  if (!SHOWABLE_IMAGES.has(original.mimeType) || original.bytes > MAX_DISPLAY_ORIGINAL_BYTES) return null;
  return readOriginal(projectId, photoId, { inline: true }).catch(() => null);
}

/* -------------------------------------------------------- playable copies */

/** Where a video's browser-playable copy is kept (always MP4). */
export function playableKey(projectId: string, photoId: string): string {
  assertId(photoId, "Photo");
  return `${photoPrefix(projectId)}/${photoId}-playable.mp4`;
}

/**
 * A video's playable copy: a short-lived link when hosted, else the bytes.
 * Not found when none has been made yet.
 */
export async function readPlayable(
  projectId: string,
  photoId: string,
): Promise<{ link: string } | { bytes: Buffer; mimeType: string; name: string }> {
  const photo = await photoOf(projectId, photoId);
  if (!photo.playable || !("bytes" in photo.playable)) throw notFound("Playable video");
  const key = playableKey(projectId, photoId);
  const link = await getStorage().blobLink(key, 3600);
  if (link) return { link };
  const bytes = await getStorage().readBlob(key);
  if (!bytes) throw notFound("Playable video");
  const base = (photo.original?.name || photo.originalName).replace(/\.[^.]+$/, "");
  return { bytes, mimeType: "video/mp4", name: `${base}.mp4` };
}

/**
 * Records a video's playable copy (or that none can be made) for the
 * original it was made from. If the original was replaced or the video
 * removed meanwhile, the copy is thrown away instead.
 */
export async function savePlayable(
  projectId: string,
  photoId: string,
  madeFrom: { mimeType: string; bytes: number },
  result: { bytes: Buffer } | { failed: "too-long" | "unreadable" },
): Promise<Project> {
  const key = playableKey(projectId, photoId);
  if ("bytes" in result) await getStorage().writeBlob(key, result.bytes, "video/mp4");
  let current = true;
  const project = await updateProject(projectId, (project) => {
    const photo = project.photos.find((p) => p.id === photoId);
    current = !!photo?.original && photo.original.mimeType === madeFrom.mimeType && photo.original.bytes === madeFrom.bytes;
    if (!photo || !current) return;
    const madeAt = new Date().toISOString();
    photo.playable = "bytes" in result ? { bytes: result.bytes.byteLength, madeAt } : { failed: result.failed, madeAt, converter: PLAYABLE_CONVERTER };
  });
  if (!current && "bytes" in result) await getStorage().remove(key);
  return project;
}
