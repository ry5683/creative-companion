import { badRequest, notFound } from "./errors";
import { getStorage, type UploadTarget } from "./storage";
import { checkDeclaredSize } from "./uploads";

/**
 * Your website capture (a screenshot or scrolling video of a post on your
 * blog, stitched in the browser: see lib/site/capture.ts), kept in your
 * account so the blog preview looks right in every browser.
 *
 * The images go straight from the browser to storage, at
 * uploads/site/<stamp>/<part>, and site-capture.json says which ones make
 * up the capture. Only one capture is kept: a new one replaces the old.
 */

const DOC = "site-capture.json";
const TYPES: Record<string, string> = { "image/png": "png", "image/jpeg": "jpg", "image/webp": "webp" };
const PART = /^(head|foot|hcrop|bcrop|full-(\d{1,3}))$/;
/** A very long page is a few dozen tiles. */
const MAX_TILES = 200;
const MAX_PART_BYTES = 200 * 1024 * 1024;

export interface CapturePart {
  name: string;
  type: string;
}

export interface StoredCaptureDoc {
  at: string;
  measure: unknown;
  fonts: unknown;
  parts: CapturePart[];
}

function stampOf(at: string): string {
  const t = Date.parse(at);
  if (Number.isNaN(t)) throw badRequest("Say when the capture was made.");
  return String(t);
}

function partKey(at: string, part: CapturePart): string {
  const m = PART.exec(part.name);
  if (!m || (m[2] !== undefined && Number(m[2]) >= MAX_TILES)) throw badRequest("Unknown part of a capture.");
  const ext = TYPES[part.type];
  if (!ext) throw badRequest("Capture images must be PNG, JPEG or WebP.");
  return `uploads/site/${stampOf(at)}/${part.name}.${ext}`;
}

function cleanParts(raw: unknown): CapturePart[] {
  if (!Array.isArray(raw) || raw.length === 0 || raw.length > MAX_TILES + 4) throw badRequest("No capture images were sent.");
  const parts = raw.map((p) => {
    const o = (p && typeof p === "object" ? p : {}) as Record<string, unknown>;
    return { name: String(o.name ?? ""), type: String(o.type ?? "") };
  });
  if (!parts.some((p) => p.name === "head")) throw badRequest("A capture needs its top.");
  if (new Set(parts.map((p) => p.name)).size !== parts.length) throw badRequest("A capture part was sent twice.");
  return parts;
}

export async function getCaptureDoc(): Promise<StoredCaptureDoc | null> {
  const doc = await getStorage().readJson<StoredCaptureDoc>(DOC);
  return doc && typeof doc.at === "string" && Array.isArray(doc.parts) ? doc : null;
}

/** Where to send each image of a new capture. Nothing changes until finishCapture(). */
export async function startCapture(body: Record<string, unknown>): Promise<{ targets: Record<string, UploadTarget> }> {
  const at = typeof body.at === "string" ? body.at : "";
  const raw = Array.isArray(body.parts) ? body.parts : [];
  const parts = cleanParts(raw);
  const targets: Record<string, UploadTarget> = {};
  for (const [i, part] of parts.entries()) {
    checkDeclaredSize((raw[i] as { size?: unknown }).size, MAX_PART_BYTES);
    targets[part.name] = await getStorage().uploadTarget(partKey(at, part), part.type);
  }
  return { targets };
}

/** Records a capture once all its images are in storage, and removes the one before it. */
export async function finishCapture(body: Record<string, unknown>): Promise<StoredCaptureDoc> {
  const at = typeof body.at === "string" ? body.at : "";
  const parts = cleanParts(body.parts);
  for (const part of parts) {
    const size = await getStorage().blobSize(partKey(at, part));
    if (!size) throw badRequest("Part of the capture didn't arrive. Try again.");
  }
  if (!body.measure || typeof body.measure !== "object") throw badRequest("The capture's measures are missing.");
  const doc: StoredCaptureDoc = { at: new Date(Date.parse(at)).toISOString(), measure: body.measure, fonts: body.fonts ?? null, parts };
  const before = await getCaptureDoc();
  await getStorage().writeJson(DOC, doc);
  if (before && stampOf(before.at) !== stampOf(doc.at)) await getStorage().removeAll(`uploads/site/${stampOf(before.at)}`);
  return doc;
}

/** One image of the kept capture: a link when storage gives one, else its bytes. */
export async function readCapturePart(name: string): Promise<{ link: string } | { bytes: Buffer; type: string }> {
  const doc = await getCaptureDoc();
  const part = doc?.parts.find((p) => p.name === name);
  if (!doc || !part) throw notFound("Capture");
  const key = partKey(doc.at, part);
  const link = await getStorage().blobLink(key, 300);
  if (link) return { link };
  const bytes = await getStorage().readBlob(key);
  if (!bytes) throw notFound("Capture");
  return { bytes, type: part.type };
}

export async function forgetCaptureDoc(): Promise<void> {
  const doc = await getCaptureDoc();
  if (doc) await getStorage().removeAll(`uploads/site/${stampOf(doc.at)}`);
  await getStorage().remove(DOC);
}
