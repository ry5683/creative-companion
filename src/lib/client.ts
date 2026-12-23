/** Browser-side helpers: calling the API and preparing photos for upload. */

import { isNativeApp, shareFilesNatively } from "./nativeApp";
import { findRawPreview, isRaw } from "./rawPreview";

/** An API error with the server's status, code and a message that is safe to show the person. */
export class ApiError extends Error {
  constructor(
    public readonly status: number,
    public readonly code: string,
    message: string,
  ) {
    super(message);
  }
}

/**
 * Fired when the server refuses something because of the person's plan
 * (codes NEEDS_CREATOR, NEEDS_STUDIO, SHOOT_LIMIT). The upgrade sheet
 * listens for it (components/UpgradeSheet.tsx), so every screen gets the
 * same friendly answer without handling it itself. Detail: `{ code, message }`.
 */
export const PLAN_REFUSED_EVENT = "cc:plan-refused";
const PLAN_CODES = new Set(["NEEDS_CREATOR", "NEEDS_STUDIO", "SHOOT_LIMIT"]);

/**
 * Calls one of the app's API routes and returns its JSON. Every failure becomes an ApiError with a readable message.
 * When hosted and the sign-in has ended, it also sends the person to the sign-in page.
 */
export async function api<T>(path: string, init?: RequestInit): Promise<T> {
  let response: Response;
  try {
    response = await fetch(path, init);
  } catch {
    // Locally the server is a program on this Mac that may have been closed; online it is the connection.
    const local = ["localhost", "127.0.0.1", "[::1]"].includes(window.location.hostname);
    throw new ApiError(
      0,
      "NETWORK",
      local
        ? "Could not reach the app server. Is it still running?"
        : "Could not reach Creative Companion. Check your internet connection and try again.",
    );
  }
  let body: unknown = null;
  try {
    body = await response.json();
  } catch {
    // handled below
  }
  if (!response.ok) {
    const error = (body as { error?: { code?: string; message?: string } } | null)?.error;
    // Hosted: the session ended (signed out elsewhere, expired). Go sign in again.
    const ended = error?.code === "SIGN_IN_REQUIRED" || error?.code === "SIGNED_OUT_IDLE";
    if (response.status === 401 && ended && window.location.pathname !== "/sign-in") {
      // A full page load on purpose, so nothing from the ended session stays in memory.
      window.location.href = error?.code === "SIGNED_OUT_IDLE" ? "/sign-in?reason=idle" : "/sign-in";
    }
    if (error?.code && PLAN_CODES.has(error.code)) {
      window.dispatchEvent(new CustomEvent(PLAN_REFUSED_EVENT, { detail: { code: error.code, message: error.message ?? "" } }));
    }
    throw new ApiError(
      response.status,
      error?.code ?? "UNKNOWN",
      error?.message ?? `The request failed (${response.status}).`,
    );
  }
  return body as T;
}

/** Request options for sending `body` as JSON with the given method. */
export const jsonRequest = (method: string, body: unknown): RequestInit => ({
  method,
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify(body),
});

/** RAW files (DNG and similar), re-exported for the upload screens. */
export { isRaw };

function readViaFileReader(blob: Blob): Promise<ArrayBuffer> {
  return new Promise((resolve, reject) => {
    if (typeof FileReader === "undefined") {
      reject(new Error("no-filereader"));
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      if (reader.result instanceof ArrayBuffer) resolve(reader.result);
      else reject(new Error("filereader-not-buffer"));
    };
    reader.onerror = () => reject(reader.error ?? new Error("filereader-failed"));
    reader.readAsArrayBuffer(blob);
  });
}

async function readBlobBuffer(blob: Blob, log?: string[]): Promise<ArrayBuffer> {
  try {
    return await blob.arrayBuffer();
  } catch (err) {
    log?.push(`read:${err instanceof Error ? err.name + "/" + err.message : String(err)}`.slice(0, 80));
  }
  try {
    return await readViaFileReader(blob);
  } catch (err) {
    log?.push(`fr:${err instanceof Error ? err.name + "/" + err.message : String(err)}`.slice(0, 80));
  }
  if (typeof Response !== "undefined") {
    try {
      return await new Response(blob).arrayBuffer();
    } catch (err) {
      log?.push(`resp:${err instanceof Error ? err.name + "/" + err.message : String(err)}`.slice(0, 80));
      throw err;
    }
  }
  throw new Error("Could not read file bytes.");
}

/**
 * Copies picked photos into memory straight away. On iPhones the files a
 * picker hands over can stop being readable a moment later (when the page
 * regains focus, the microphone restarts, or the picker is reset), so read
 * them while they are fresh. Videos are left as they are: they can be huge.
 */
export async function snapshotFiles(files: FileList | File[] | null): Promise<File[]> {
  const list = [...(files ?? [])];
  return Promise.all(
    list.map(async (file) => {
      const isImage = file.type.startsWith("image/") || /\.(jpe?g|png|webp|hei[cf]|dng)$/i.test(file.name);
      if (!isImage || file.size > 80 * 1024 * 1024) return file;
      try {
        const bytes = await readBlobBuffer(file);
        if (bytes.byteLength === 0) return file;
        return new File([bytes], file.name, { type: file.type, lastModified: file.lastModified });
      } catch {
        return file;
      }
    }),
  );
}

/** iPhone photos (HEIC) open in Safari but not in Chrome or Firefox. */
export function isHeic(file: Blob & { name?: string }): boolean {
  return /^image\/hei[cf]/i.test(file.type) || /\.hei[cf]$/i.test(file.name ?? "");
}

/** Detects JPEG, PNG, or WebP magic bytes from the start of a file buffer. */
export function detectImageMime(buf: Uint8Array): "image/jpeg" | "image/png" | "image/webp" | null {
  if (buf.length >= 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return "image/jpeg";
  if (
    buf.length >= 8 &&
    buf[0] === 0x89 &&
    buf[1] === 0x50 &&
    buf[2] === 0x4e &&
    buf[3] === 0x47 &&
    buf[4] === 0x0d &&
    buf[5] === 0x0a &&
    buf[6] === 0x1a &&
    buf[7] === 0x0a
  ) {
    return "image/png";
  }
  if (
    buf.length >= 12 &&
    buf[0] === 0x52 &&
    buf[1] === 0x49 &&
    buf[2] === 0x46 &&
    buf[3] === 0x46 &&
    buf[8] === 0x57 &&
    buf[9] === 0x45 &&
    buf[10] === 0x42 &&
    buf[11] === 0x50
  ) {
    return "image/webp";
  }
  return null;
}

/** Detects HEIC/HEIF container bytes even when iOS/Chrome named the file .jpeg or .jpg. */
export async function hasHeicBytes(file: Blob): Promise<boolean> {
  if (file.size < 12) return false;
  try {
    const buf = new Uint8Array(await file.slice(0, 16).arrayBuffer());
    const box = String.fromCharCode(buf[4], buf[5], buf[6], buf[7]);
    const brand = String.fromCharCode(buf[8], buf[9], buf[10], buf[11]).toLowerCase();
    return box === "ftyp" && ["heic", "heix", "hevc", "hevx", "heim", "heis", "mif1", "msf1"].includes(brand);
  } catch {
    return false;
  }
}

/** What to tell the person when the browser can't open a photo, with what to do instead. */
export function unreadablePhoto(file: Blob & { name?: string }, actualHeic = false, permissionBlocked = false): string {
  const name = file.name ? `"${file.name}"` : "That photo";
  if (permissionBlocked) {
    return `${name} couldn't be read by this browser (the phone or browser blocked access to the file — this happens with some iCloud photos and screenshots in Chrome on iPhone). Try opening the image in Photos first, saving it to Files and picking it from Files, or uploading in Safari.`;
  }
  if (actualHeic || isHeic(file)) {
    return `${name} is an iPhone photo (HEIC), which this browser can't open. Add it from Safari, or export it as a JPEG from Photos or Lightroom first.`;
  }
  if (isRaw(file)) return `${name} is a RAW file without a preview this browser can show. Export it as a JPEG first.`;
  return `${name} could not be opened. Photos must be JPEG, PNG, WebP, DNG or, in Safari, HEIC.`;
}

type DecodedImage =
  | { kind: "bitmap"; source: ImageBitmap; width: number; height: number; orientation: number; close: () => void }
  | { kind: "element"; source: HTMLImageElement; width: number; height: number; orientation: number; close: () => void };

function loadImageSrc(src: string, revoke: boolean): Promise<DecodedImage> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => {
      const width = img.naturalWidth || img.width;
      const height = img.naturalHeight || img.height;
      if (!width || !height) {
        if (revoke) URL.revokeObjectURL(src);
        reject(new Error("empty-image"));
        return;
      }
      resolve({
        kind: "element",
        source: img,
        width,
        height,
        orientation: 1,
        close: () => {
          if (revoke) URL.revokeObjectURL(src);
        },
      });
    };
    img.onerror = () => {
      if (revoke) URL.revokeObjectURL(src);
      reject(new Error("img-load-failed"));
    };
    img.src = src;
  });
}

function loadImageElement(blob: Blob): Promise<DecodedImage> {
  return loadImageSrc(URL.createObjectURL(blob), true);
}

function loadImageDataUrl(blob: Blob): Promise<DecodedImage> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      loadImageSrc(String(reader.result), false).then(resolve, reject);
    };
    reader.onerror = () => reject(reader.error ?? new Error("file-read-failed"));
    reader.readAsDataURL(blob);
  });
}

async function decodeAny(blob: Blob, orientation = 1, useFromImage = true, log: string[] = []): Promise<DecodedImage> {
  const note = (step: string, err: unknown) => log.push(`${step}:${err instanceof Error ? err.name + "/" + err.message : String(err)}`.slice(0, 80));
  if (typeof createImageBitmap === "function") {
    if (useFromImage) {
      try {
        const bitmap = await createImageBitmap(blob, { imageOrientation: "from-image" });
        return { kind: "bitmap", source: bitmap, width: bitmap.width, height: bitmap.height, orientation, close: () => bitmap.close() };
      } catch (err) {
        note("bitmap-oriented", err);
      }
    }
    try {
      const bitmap = await createImageBitmap(blob);
      return { kind: "bitmap", source: bitmap, width: bitmap.width, height: bitmap.height, orientation, close: () => bitmap.close() };
    } catch (err) {
      note("bitmap", err);
    }
  }
  try {
    return await loadImageElement(blob);
  } catch (err) {
    note("img-url", err);
  }
  try {
    return await loadImageDataUrl(blob);
  } catch (err) {
    note("img-data", err);
    throw err;
  }
}

/**
 * Width and height from a JPEG's frame header, so a very large photo can be
 * decoded straight to a small size (phones run out of memory decoding 24-48 MP
 * photos at full size).
 */
export function jpegSize(buf: Uint8Array): { width: number; height: number } | null {
  if (buf[0] !== 0xff || buf[1] !== 0xd8) return null;
  let i = 2;
  while (i + 9 < buf.length) {
    if (buf[i] !== 0xff) return null;
    const marker = buf[i + 1];
    if (marker === 0xff) {
      i += 1;
      continue;
    }
    const len = (buf[i + 2] << 8) | buf[i + 3];
    // SOF0-SOF15, except DHT (C4), JPG (C8) and DAC (CC).
    if (marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc) {
      const height = (buf[i + 5] << 8) | buf[i + 6];
      const width = (buf[i + 7] << 8) | buf[i + 8];
      return width && height ? { width, height } : null;
    }
    i += 2 + len;
  }
  return null;
}

/** Decodes a photo already shrunk to fit maxEdge, which needs far less memory. */
async function decodeSmall(blob: Blob, bytes: Uint8Array, maxEdge: number, log: string[]): Promise<DecodedImage | null> {
  const size = jpegSize(bytes);
  if (!size || typeof createImageBitmap !== "function") return null;
  const scale = Math.min(1, maxEdge / Math.max(size.width, size.height));
  if (scale >= 1) return null;
  try {
    const bitmap = await createImageBitmap(blob, {
      resizeWidth: Math.max(1, Math.round(size.width * scale)),
      resizeHeight: Math.max(1, Math.round(size.height * scale)),
      resizeQuality: "high",
    });
    return { kind: "bitmap", source: bitmap, width: bitmap.width, height: bitmap.height, orientation: 1, close: () => bitmap.close() };
  } catch (err) {
    log.push(`bitmap-small:${err instanceof Error ? err.name : String(err)}`);
    return null;
  }
}

/**
 * Opens a photo for drawing. Reads the file bytes into memory straight away
 * so clearing a file input never invalidates the underlying handle on iOS.
 * If JS byte reading is blocked (NotReadableError), falls back to decoding
 * the File directly via createImageBitmap / <img> object URL.
 */
async function openPhoto(file: Blob, maxEdge: number, log: string[]): Promise<{ decoded: DecodedImage; bytes: Uint8Array | null }> {
  let rawBuffer: ArrayBuffer | null = null;
  let readErr: unknown = null;
  try {
    rawBuffer = await readBlobBuffer(file, log);
  } catch (err) {
    readErr = err;
  }
  if (!rawBuffer) {
    if (isRaw(file as Blob & { name?: string })) throw readErr instanceof Error ? readErr : new Error(unreadablePhoto(file));
    // Direct decode on the File handle — matches how the original working code decoded photos.
    return { decoded: await decodeAny(file, 1, true, log), bytes: null };
  }
  const bytes = new Uint8Array(rawBuffer);
  if (bytes.byteLength === 0) {
    const name = (file as Blob & { name?: string }).name;
    throw new Error(name ? `"${name}" had 0 bytes when selected. If it is stored in iCloud, open it in Photos first and try again.` : "That photo was empty (0 bytes).");
  }
  if (isRaw(file as Blob & { name?: string })) {
    const preview = findRawPreview(rawBuffer);
    if (!preview) throw new Error(unreadablePhoto(file));
    const jpeg = new Blob([bytes.subarray(preview.offset, preview.offset + preview.length)], { type: "image/jpeg" });
    // The preview has no orientation of its own: turn it here, not from its (absent) EXIF.
    return { decoded: await decodeAny(jpeg, preview.orientation, false, log), bytes };
  }
  const detected = detectImageMime(bytes);
  const memBlob = new Blob([bytes], { type: detected || file.type || "application/octet-stream" });
  try {
    return { decoded: await decodeAny(memBlob, 1, true, log), bytes };
  } catch (err) {
    // Full-size decoding can run out of memory on phones: try decoding straight to a small size.
    const small = await decodeSmall(memBlob, bytes, maxEdge, log);
    if (small) return { decoded: small, bytes };
    throw err;
  }
}

/**
 * Shrinks a photo in the browser before upload and re-encodes it as JPEG.
 * Re-encoding through a canvas also drops embedded metadata such as GPS
 * location and camera serial numbers.
 */
export async function resizeImage(file: Blob, maxEdge = 1568, quality = 0.85): Promise<Blob> {
  let decoded: DecodedImage;
  const log: string[] = [];
  try {
    ({ decoded } = await openPhoto(file, maxEdge, log));
  } catch (err) {
    if (err instanceof Error && err.message.includes("0 bytes")) throw err;
    let readBlocked = log.some((entry) => entry.includes("NotReadableError"));
    try {
      const bytes = new Uint8Array(await file.arrayBuffer());
      const detected = detectImageMime(bytes);
      // If the file really is a JPEG, PNG, or WebP small enough for the working copy, pass it through instead of failing.
      if (detected && bytes.byteLength > 0 && bytes.byteLength <= 5 * 1024 * 1024) {
        return new Blob([bytes], { type: detected });
      }
    } catch (readErr) {
      if (readErr instanceof Error && readErr.name === "NotReadableError") readBlocked = true;
    }
    const actualHeic = readBlocked ? false : await hasHeicBytes(file);
    throw new Error(unreadablePhoto(file, actualHeic, readBlocked));
  }
  try {
    const scale = Math.min(1, maxEdge / Math.max(decoded.width, decoded.height));
    const w = Math.max(1, Math.round(decoded.width * scale));
    const h = Math.max(1, Math.round(decoded.height * scale));
    // Orientations 5 to 8 turn the picture on its side.
    const sideways = decoded.orientation >= 5;
    const canvas = document.createElement("canvas");
    canvas.width = sideways ? h : w;
    canvas.height = sideways ? w : h;
    const context = canvas.getContext("2d");
    if (!context) throw new Error("This browser cannot resize images.");
    context.setTransform(...orientationMatrix(decoded.orientation, w, h));
    context.drawImage(decoded.source, 0, 0, w, h);
    return await new Promise<Blob>((resolve, reject) => {
      canvas.toBlob(
        (blob) => (blob ? resolve(blob) : reject(new Error("Could not prepare that photo."))),
        "image/jpeg",
        quality,
      );
    });
  } finally {
    decoded.close();
  }
}

/** The canvas transform that shows a w x h image the right way up for an EXIF orientation. */
export function orientationMatrix(orientation: number, w: number, h: number): [number, number, number, number, number, number] {
  switch (orientation) {
    case 2: return [-1, 0, 0, 1, w, 0];
    case 3: return [-1, 0, 0, -1, w, h];
    case 4: return [1, 0, 0, -1, 0, h];
    case 5: return [0, 1, 1, 0, 0, 0];
    case 6: return [0, 1, -1, 0, h, 0];
    case 7: return [0, -1, -1, 0, h, w];
    case 8: return [0, -1, 1, 0, 0, w];
    default: return [1, 0, 0, 1, 0, 0];
  }
}

/**
 * Sends a file straight to storage through a link the server made for it
 * (see lib/uploads.ts), never through the app's own server when hosted.
 * Reports progress from 0 to 1 when asked.
 */
export function sendDirect(
  target: { url: string; headers: Record<string, string> },
  body: Blob,
  onProgress?: (done: number) => void,
): Promise<void> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open("PUT", target.url);
    for (const [k, v] of Object.entries(target.headers)) xhr.setRequestHeader(k, v);
    if (onProgress) xhr.upload.onprogress = (e) => e.lengthComputable && onProgress(e.loaded / e.total);
    xhr.onload = () => {
      if (xhr.status >= 200 && xhr.status < 300) return resolve();
      // Storage refuses files over the plan's upload limit with 413 (or a 400 that says so).
      if (xhr.status === 413 || /exceeded the maximum allowed size|too large/i.test(xhr.responseText)) {
        return reject(new Error("too-large"));
      }
      reject(new Error(`upload-${xhr.status}`));
    };
    xhr.onerror = () => reject(new Error("offline"));
    xhr.send(body);
  });
}

/** Copies text to the clipboard. */
export async function copyText(value: string): Promise<void> {
  await navigator.clipboard.writeText(value);
}

/** Saves text as a file in the browser's downloads. */
export function downloadText(fileName: string, value: string): void {
  // A web view can't download; in the iPhone app the share sheet has Save to Files.
  if (isNativeApp()) {
    void shareFilesNatively([new File([value], fileName, { type: "text/plain" })]).catch(() => undefined);
    return;
  }
  const url = URL.createObjectURL(new Blob([value], { type: "text/plain;charset=utf-8" }));
  const link = document.createElement("a");
  link.href = url;
  link.download = fileName;
  link.click();
  URL.revokeObjectURL(url);
}
