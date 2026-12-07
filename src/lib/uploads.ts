import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { AppError, badRequest } from "./errors";
import { assertKey } from "./storage";

/**
 * Files the browser sends straight to storage (full-quality originals and
 * website captures), and what the server checks about them.
 *
 * Hosted, the browser PUTs to a signed Supabase upload link. Locally it
 * PUTs to /api/uploads/local with a link signed here for one key, one type
 * and ten minutes, so nothing else can be written through that route.
 */

/** What an original may be, by type, and the extension it is stored with. */
export const ORIGINAL_TYPES: Record<string, string> = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
  "image/heic": "heic",
  "image/heif": "heif",
  "image/x-adobe-dng": "dng",
  "image/dng": "dng",
  "video/quicktime": "mov",
  "video/mp4": "mp4",
  "video/x-m4v": "m4v",
  "video/webm": "webm",
  "video/x-matroska": "mkv",
  "video/x-msvideo": "avi",
  "video/avi": "avi",
  "video/mp2t": "mts",
  "application/mxf": "mxf",
  "video/mxf": "mxf",
  "video/3gpp": "3gp",
  "video/3gpp2": "3g2",
  "video/x-ms-wmv": "wmv",
  "video/x-flv": "flv",
  "video/mpeg": "mpeg",
  "video/ogg": "ogv",
  "video/x-dv": "dv",
  "video/hevc": "mp4",
};

/** Browsers often send no type (or generic octet-stream) for camera RAW/HEIC/video formats, so the name decides. */
const BY_EXTENSION: Record<string, string> = {
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  png: "image/png",
  webp: "image/webp",
  heic: "image/heic",
  heif: "image/heif",
  hif: "image/heif",
  dng: "image/x-adobe-dng",
  mov: "video/quicktime",
  qt: "video/quicktime",
  mp4: "video/mp4",
  m4v: "video/x-m4v",
  webm: "video/webm",
  mkv: "video/x-matroska",
  avi: "video/x-msvideo",
  mts: "video/mp2t",
  m2ts: "video/mp2t",
  ts: "video/mp2t",
  mxf: "application/mxf",
  "3gp": "video/3gpp",
  "3g2": "video/3gpp2",
  wmv: "video/x-ms-wmv",
  flv: "video/x-flv",
  mpg: "video/mpeg",
  mpeg: "video/mpeg",
  ogv: "video/ogg",
  dv: "video/x-dv",
  insv: "video/mp4",
  lrv: "video/mp4",
  braw: "video/quicktime",
  r3d: "video/quicktime",
  vob: "video/mpeg",
};

export function isVideoMime(mimeType: string): boolean {
  const t = mimeType.toLowerCase().trim();
  return t.startsWith("video/") || t === "application/mxf";
}

/** The stored type for a file the browser describes, or null when it isn't one we keep. */
export function originalType(name: string, type: string): string | null {
  const t = type.toLowerCase().trim();
  if (ORIGINAL_TYPES[t]) return t === "image/dng" ? "image/x-adobe-dng" : t;
  const ext = /\.([a-z0-9]+)$/i.exec(name)?.[1]?.toLowerCase() ?? "";
  if (t.startsWith("video/")) return BY_EXTENSION[ext] ?? "video/mp4";
  // A generic type ("" or octet-stream) leaves it to the name.
  if (t === "" || t === "application/octet-stream") return BY_EXTENSION[ext] ?? null;
  return null;
}

/**
 * The most one original may be. The storage plan's own upload limit is
 * usually lower (50 MB on Supabase Free) and is what the person meets; this
 * only stops absurd claims before any link is made.
 */
export const MAX_ORIGINAL_BYTES = 5 * 1024 * 1024 * 1024;

export function checkDeclaredSize(size: unknown, max: number): number {
  const n = Number(size);
  if (!Number.isInteger(n) || n <= 0) throw badRequest("That file is empty.");
  if (n > max) throw new AppError(413, "TOO_LARGE", "That file is too large to keep.");
  return n;
}

/* ------------------------------------------------------- local uploads */

// A new secret each time the server starts: a link never outlives it.
const SECRET = randomBytes(32);
const LIFETIME_MS = 10 * 60 * 1000;

function sign(key: string, mimeType: string, expires: number): string {
  return createHmac("sha256", SECRET).update(`${key}\n${mimeType}\n${expires}`).digest("base64url");
}

export function localUploadUrl(key: string, mimeType: string, now = Date.now()): string {
  const expires = now + LIFETIME_MS;
  const q = new URLSearchParams({ key: assertKey(key), type: mimeType, expires: String(expires), sig: sign(key, mimeType, expires) });
  return `/api/uploads/local?${q}`;
}

/** The key and type a local upload link was made for, or an error when it was changed or has expired. */
export function checkLocalUpload(url: URL, now = Date.now()): { key: string; mimeType: string } {
  const key = url.searchParams.get("key") ?? "";
  const mimeType = url.searchParams.get("type") ?? "";
  const expires = Number(url.searchParams.get("expires"));
  const given = Buffer.from(url.searchParams.get("sig") ?? "");
  const want = Buffer.from(sign(key, mimeType, expires));
  if (given.length !== want.length || !timingSafeEqual(given, want)) {
    throw new AppError(403, "FORBIDDEN", "That upload link is not valid.");
  }
  if (!Number.isFinite(expires) || expires < now) throw new AppError(403, "FORBIDDEN", "That upload link has expired.");
  return { key: assertKey(key), mimeType };
}
