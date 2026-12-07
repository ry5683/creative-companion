/**
 * Handing a finished post to a social app on the phone. The photos go
 * through the phone's share sheet, already cropped and in order; the words
 * go on the clipboard in the same tap, because iOS drops any photos shared
 * together with text, and Instagram, Facebook and TikTok ignore shared text
 * anyway. The photographer picks the app, pastes, and posts.
 */
import { cropBox, CENTER } from "./postFrame";
import { PLATFORM_RULES, type Platform } from "./platforms";
import type { PhotoFocus } from "./types";

export type ShareTarget = Platform | "tiktok";

export const TARGET_NAMES: Record<ShareTarget, string> = {
  ...Object.fromEntries(Object.entries(PLATFORM_RULES).map(([p, r]) => [p, r.name])),
  tiktok: "TikTok",
} as Record<ShareTarget, string>;

/** The most photos each app takes in one post through the share sheet. */
export function maxPhotosFor(target: ShareTarget): number {
  // TikTok photo posts take up to 35; the reel never has more than 12.
  return target === "tiktok" ? 35 : PLATFORM_RULES[target].maxPhotos;
}

/** A link that opens the app with the words already in, for apps that take text that way. Never photos. */
export function wordsOnlyLink(target: ShareTarget, text: string): string | null {
  const t = encodeURIComponent(text);
  if (target === "x") return `https://x.com/intent/tweet?text=${t}`;
  if (target === "threads") return `https://www.threads.com/intent/post?text=${t}`;
  if (target === "bluesky") return `https://bsky.app/intent/compose?text=${t}`;
  return null;
}

/**
 * Copies text right now, inside the tap, without waiting on anything, so a
 * share sheet can still open in the same tap. The old select-and-copy runs
 * synchronously; the modern clipboard is the fallback.
 */
export function copyNow(text: string): Promise<boolean> {
  const area = document.createElement("textarea");
  area.value = text;
  area.setAttribute("readonly", "");
  area.style.position = "fixed";
  area.style.top = "0";
  area.style.opacity = "0";
  area.style.fontSize = "16px"; // no zoom on iOS
  document.body.appendChild(area);
  const focused = document.activeElement as HTMLElement | null;
  area.select();
  area.setSelectionRange(0, text.length);
  let ok = false;
  try {
    ok = document.execCommand("copy");
  } catch {
    ok = false;
  }
  area.remove();
  focused?.focus?.({ preventScroll: true });
  if (ok) return Promise.resolve(true);
  if (!navigator.clipboard?.writeText) return Promise.resolve(false);
  return navigator.clipboard.writeText(text).then(
    () => true,
    () => false,
  );
}

/** Whether this browser can hand photos to other apps. */
export function canShareFiles(): boolean {
  if (typeof navigator === "undefined" || typeof navigator.canShare !== "function") return false;
  try {
    return navigator.canShare({ files: [new File([new Uint8Array(1)], "test.jpg", { type: "image/jpeg" })] });
  } catch {
    return false;
  }
}

/** A phone or tablet: a touch screen as the main pointer. Computers keep the QR code. */
export function isTouchDevice(): boolean {
  return typeof window !== "undefined" && window.matchMedia?.("(pointer: coarse)").matches === true;
}

/** iOS Safari refuses a canvas above about 16.7 million pixels. */
const MAX_PIXELS = 16_000_000;

const VIDEO_EXT_BY_TYPE: Record<string, string> = {
  "video/quicktime": "mov",
  "video/mp4": "mp4",
  "video/webm": "webm",
  "video/x-matroska": "mkv",
  "video/x-msvideo": "avi",
  "video/3gpp": "3gp",
  "video/mp2t": "ts",
};

/**
 * Downloads a photo or video and crops photos to the post's frame, where the
 * preview shows it. Videos, or photos already in that shape / with no frame
 * asked for, are passed on untouched.
 */
export async function framedFile(
  url: string,
  name: string,
  ratio: number | null,
  focus: PhotoFocus = CENTER,
): Promise<File> {
  const response = await fetch(url);
  if (!response.ok) throw new Error("Couldn't get a file.");
  const blob = await response.blob();
  const type = blob.type || "image/jpeg";
  if (type.startsWith("video/")) {
    const ext = VIDEO_EXT_BY_TYPE[type] ?? "mp4";
    return new File([blob], `${name}.${ext}`, { type });
  }
  const ext = type === "image/png" ? "png" : type === "image/webp" ? "webp" : "jpg";
  const untouched = () => new File([blob], `${name}.${ext}`, { type });
  if (ratio === null || typeof createImageBitmap !== "function") return untouched();
  let bitmap: ImageBitmap;
  try {
    bitmap = await createImageBitmap(blob);
  } catch {
    return untouched();
  }
  try {
    const { width, height } = bitmap;
    if (Math.abs(width / height - ratio) < 0.01) return untouched();
    const box = cropBox(width, height, ratio, focus);
    const scale = Math.min(1, Math.sqrt(MAX_PIXELS / (box.sw * box.sh)));
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(box.sw * scale));
    canvas.height = Math.max(1, Math.round(box.sh * scale));
    const context = canvas.getContext("2d");
    if (!context) return untouched();
    context.imageSmoothingQuality = "high";
    context.drawImage(bitmap, box.sx, box.sy, box.sw, box.sh, 0, 0, canvas.width, canvas.height);
    const out = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/jpeg", 0.95));
    canvas.width = canvas.height = 0; // frees the memory straight away on iOS
    return out ? new File([out], `${name}.jpg`, { type: "image/jpeg" }) : untouched();
  } finally {
    bitmap.close();
  }
}

/**
 * Attempts to launch a native app via its deep link. If the browser stays
 * visible and focused after `timeoutMs` (meaning the app isn't installed or
 * couldn't open), opens the store page automatically and notifies `onMissing`
 * so the user can install it and retry the post.
 */
export function openNativeAppWithFallback({
  nativeUrl,
  storeUrl,
  onOpened,
  onMissing,
  timeoutMs = 1400,
}: {
  nativeUrl: string;
  storeUrl: string;
  onOpened: () => void;
  onMissing: () => void;
  timeoutMs?: number;
}): () => void {
  let settled = false;
  const finish = (opened: boolean) => {
    if (settled) return;
    settled = true;
    clearTimeout(timer);
    document.removeEventListener("visibilitychange", onLeave);
    window.removeEventListener("pagehide", onLeave);
    window.removeEventListener("blur", onLeave);
    if (opened) {
      onOpened();
    } else {
      onMissing();
      if (isTouchDevice()) {
        window.location.assign(storeUrl);
      } else {
        window.open(storeUrl, "_blank", "noopener,noreferrer");
      }
    }
  };
  const onLeave = () => {
    if (document.hidden || !document.hasFocus()) finish(true);
  };
  document.addEventListener("visibilitychange", onLeave);
  window.addEventListener("pagehide", onLeave);
  window.addEventListener("blur", onLeave);

  const timer = window.setTimeout(() => {
    if (document.hidden || !document.hasFocus()) finish(true);
    else finish(false);
  }, timeoutMs);

  try {
    window.location.assign(nativeUrl);
  } catch {
    finish(false);
  }
  return () => {
    settled = true;
    clearTimeout(timer);
    document.removeEventListener("visibilitychange", onLeave);
    window.removeEventListener("pagehide", onLeave);
    window.removeEventListener("blur", onLeave);
  };
}

/** Prepares all of a post's photos, one at a time so a phone never holds two big canvases at once. */
export async function framedFiles(
  photos: { url: string; focus?: PhotoFocus }[],
  ratio: number | null,
): Promise<File[]> {
  const files: File[] = [];
  for (const [index, photo] of photos.entries()) {
    files.push(await framedFile(photo.url, `photo-${index + 1}`, ratio, photo.focus));
  }
  return files;
}
