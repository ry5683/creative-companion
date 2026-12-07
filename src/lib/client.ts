/** Browser-side helpers: calling the API and preparing photos for upload. */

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

/** iPhone photos (HEIC) open in Safari but not in Chrome or Firefox. */
export function isHeic(file: Blob & { name?: string }): boolean {
  return /^image\/hei[cf]/i.test(file.type) || /\.hei[cf]$/i.test(file.name ?? "");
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
export function unreadablePhoto(file: Blob & { name?: string }, actualHeic = false): string {
  const name = file.name ? `"${file.name}"` : "That photo";
  if (actualHeic || isHeic(file)) {
    return `${name} is an iPhone photo (HEIC), which this browser can't open. Add it from Safari, or export it as a JPEG from Photos or Lightroom first.`;
  }
  if (isRaw(file)) return `${name} is a RAW file without a preview this browser can show. Export it as a JPEG first.`;
  return `${name} could not be opened. Photos must be JPEG, PNG, WebP, DNG or, in Safari, HEIC.`;
}

type DecodedImage =
  | { kind: "bitmap"; source: ImageBitmap; width: number; height: number; orientation: number; close: () => void }
  | { kind: "element"; source: HTMLImageElement; width: number; height: number; orientation: number; close: () => void };

function loadImageElement(blob: Blob): Promise<DecodedImage> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(blob);
    const img = new Image();
    img.onload = () => {
      const width = img.naturalWidth || img.width;
      const height = img.naturalHeight || img.height;
      if (!width || !height) {
        URL.revokeObjectURL(url);
        reject(new Error("empty-image"));
        return;
      }
      resolve({
        kind: "element",
        source: img,
        width,
        height,
        orientation: 1,
        close: () => URL.revokeObjectURL(url),
      });
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error("img-load-failed"));
    };
    img.src = url;
  });
}

async function decodeAny(blob: Blob, orientation = 1, useFromImage = true): Promise<DecodedImage> {
  if (typeof createImageBitmap === "function") {
    if (useFromImage) {
      try {
        const bitmap = await createImageBitmap(blob, { imageOrientation: "from-image" });
        return { kind: "bitmap", source: bitmap, width: bitmap.width, height: bitmap.height, orientation, close: () => bitmap.close() };
      } catch {
        // iOS Chrome (WKWebView) and some browsers reject imageOrientation options or large bitmaps; fall through.
      }
    }
    try {
      const bitmap = await createImageBitmap(blob);
      return { kind: "bitmap", source: bitmap, width: bitmap.width, height: bitmap.height, orientation, close: () => bitmap.close() };
    } catch {
      // Fall through to <img> element decoding.
    }
  }
  return loadImageElement(blob);
}

/**
 * Opens a photo for drawing. A DNG is opened through the JPEG preview it
 * carries, turned the way the camera was held.
 */
async function openPhoto(file: Blob): Promise<DecodedImage> {
  if (isRaw(file as Blob & { name?: string })) {
    const preview = findRawPreview(await file.arrayBuffer());
    if (!preview) throw new Error(unreadablePhoto(file));
    const jpeg = file.slice(preview.offset, preview.offset + preview.length, "image/jpeg");
    // The preview has no orientation of its own: turn it here, not from its (absent) EXIF.
    return decodeAny(jpeg, preview.orientation, false);
  }
  return decodeAny(file, 1, true);
}

/** Detects JPEG magic bytes (FF D8 FF) even if browser canvas decoding failed. */
async function isJpegBytes(file: Blob): Promise<boolean> {
  if (file.size < 3) return false;
  try {
    const buf = new Uint8Array(await file.slice(0, 3).arrayBuffer());
    return buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff;
  } catch {
    return false;
  }
}

/**
 * Shrinks a photo in the browser before upload and re-encodes it as JPEG.
 * Re-encoding through a canvas also drops embedded metadata such as GPS
 * location and camera serial numbers.
 */
export async function resizeImage(file: Blob, maxEdge = 1568, quality = 0.85): Promise<Blob> {
  let decoded: DecodedImage;
  try {
    decoded = await openPhoto(file);
  } catch {
    // If the file really is a JPEG small enough for the working copy, pass it through instead of failing.
    if (file.size <= 5 * 1024 * 1024 && (await isJpegBytes(file))) {
      return file.type === "image/jpeg" ? file : new Blob([file], { type: "image/jpeg" });
    }
    const actualHeic = await hasHeicBytes(file);
    throw new Error(unreadablePhoto(file, actualHeic));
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
  const url = URL.createObjectURL(new Blob([value], { type: "text/plain;charset=utf-8" }));
  const link = document.createElement("a");
  link.href = url;
  link.download = fileName;
  link.click();
  URL.revokeObjectURL(url);
}
