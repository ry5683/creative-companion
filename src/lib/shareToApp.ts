/**
 * Handing a finished post to a social app on the phone. The photos go
 * through the phone's share sheet, already cropped and in order; the words
 * go on the clipboard in the same tap, because iOS drops any photos shared
 * together with text, and Instagram, Facebook and TikTok ignore shared text
 * anyway. The photographer picks the app, pastes, and posts.
 */
import { isNativeApp, shareFilesNatively } from "./nativeApp";
import { cropBox, CENTER } from "./postFrame";
import { PLATFORM_RULES, type Platform } from "./platforms";
import { UPLOAD_LINKS } from "./social/accounts";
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

/** Where to post on a computer: the composer with the words in where the site takes them, else the site itself. */
export function webPostLink(target: ShareTarget, text: string): string | null {
  return wordsOnlyLink(target, text) ?? UPLOAD_LINKS[target];
}

/** How a "Post to" tap ended: through the share sheet, closed without picking an app, or saved as downloads with the site opened. */
export type HandOff = "shared" | "canceled" | "downloaded";

/**
 * The "Post to <platform>" tap. Everything that needs the tap happens
 * before the first await, because Safari and popup blockers only honor a
 * share sheet or a new tab opened inside it:
 *
 * - The words go on the clipboard (copyNow). Many apps drop words shared
 *   with photos, so the person pastes them in the app.
 * - On a phone or tablet that can share files, the photos and videos open
 *   in the share sheet, where the person picks the app.
 * - Anywhere else (a computer, or a browser that can't share files), the
 *   files download and the platform's site opens in a new tab.
 *
 * `files` must already be in hand (prepared ahead): fetching them after
 * the tap would lose it.
 */
export function handOffPost({
  target,
  files,
  text,
}: {
  target: ShareTarget;
  files: File[];
  text: string;
}): { copied: Promise<boolean>; done: Promise<HandOff> } {
  const copied = text.trim() ? copyNow(text) : Promise.resolve(true);
  // The iPhone app: the phone's own share sheet, which a web view can't open with files.
  if (isNativeApp() && target !== "google" && files.length > 0) {
    return { copied, done: shareFilesNatively(files) };
  }
  // Google Business Profile updates are posted on Google's own page, never from a shared photo.
  const sheet = target !== "google" && files.length > 0 && isTouchDevice() && typeof navigator.canShare === "function" && navigator.canShare({ files });
  if (sheet) {
    const done = navigator.share({ files }).then(
      (): HandOff => "shared",
      (error: Error): HandOff | Promise<HandOff> => {
        if (error.name === "AbortError") return "canceled";
        // Some browsers refuse this many files, or this kind: save them instead.
        if (error.name !== "NotAllowedError") return downloadFiles(files).then(() => "downloaded");
        throw error;
      },
    );
    return { copied, done };
  }
  const site = webPostLink(target, text);
  if (site) window.open(site, "_blank", "noopener,noreferrer");
  return { copied, done: downloadFiles(files).then(() => "downloaded") };
}

/** Saves files as downloads, one at a time: browsers drop downloads started all at once. */
export async function downloadFiles(files: File[]): Promise<void> {
  // A web view can't download; in the iPhone app the share sheet has Save Images and Save to Files.
  if (isNativeApp()) {
    await shareFilesNatively(files);
    return;
  }
  for (const [index, file] of files.entries()) {
    if (index > 0) await new Promise((resolve) => setTimeout(resolve, 400));
    const url = URL.createObjectURL(file);
    const link = document.createElement("a");
    link.href = url;
    link.download = file.name;
    document.body.append(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 60_000);
  }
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
