/**
 * How the social post's photos are framed and which words go to which
 * platform. Shared by the server (which checks what is saved), the review
 * desk (which edits and previews it) and the phone (which crops the photos
 * before handing them to the app), so all three agree.
 */
import { GOOGLE_BUTTONS, PIN_TITLE_LIMIT, PLATFORMS, PLATFORM_RULES, type GoogleButton, type Platform } from "./platforms";
import { cleanWebsite } from "./credits";
import { POST_FRAMES, type CarouselDraft, type PhotoFocus, type PostFrame } from "./types";

/** Width over height for each frame. */
export const FRAME_RATIO: Record<PostFrame, number> = { portrait: 4 / 5, square: 1, landscape: 1.91 };

export const FRAME_NAMES: Record<PostFrame, string> = { portrait: "Portrait 4:5", square: "Square", landscape: "Landscape" };

/** CSS aspect-ratio for a frame. */
export const FRAME_CSS: Record<PostFrame, string> = { portrait: "4 / 5", square: "1 / 1", landscape: "1.91 / 1" };

export const CENTER: PhotoFocus = { x: 0.5, y: 0.5 };

export function frameOf(draft: Pick<CarouselDraft, "frame"> | null | undefined): PostFrame {
  return draft?.frame && (POST_FRAMES as readonly string[]).includes(draft.frame) ? draft.frame : "portrait";
}

export function focusOf(draft: Pick<CarouselDraft, "focus"> | null | undefined, photoId: string): PhotoFocus {
  const f = draft?.focus?.[photoId];
  return f ? { x: clamp01(f.x), y: clamp01(f.y) } : CENTER;
}

const clamp01 = (n: number) => (Number.isFinite(n) ? Math.min(1, Math.max(0, n)) : 0.5);

/** Reads a frame sent by the browser; null when it isn't one. */
export function readFrame(value: unknown): PostFrame | null {
  return typeof value === "string" && (POST_FRAMES as readonly string[]).includes(value) ? (value as PostFrame) : null;
}

/** Reads crop positions sent by the browser, keeping only this shoot's photos. Centered ones are dropped. */
export function readFocus(value: unknown, photoIds: string[]): Record<string, PhotoFocus> {
  const out: Record<string, PhotoFocus> = {};
  if (typeof value !== "object" || value === null || Array.isArray(value)) return out;
  for (const [id, raw] of Object.entries(value as Record<string, unknown>)) {
    if (!photoIds.includes(id) || typeof raw !== "object" || raw === null) continue;
    const { x, y } = raw as Record<string, unknown>;
    if (typeof x !== "number" || typeof y !== "number" || !Number.isFinite(x) || !Number.isFinite(y)) continue;
    const focus = { x: Math.round(clamp01(x) * 1000) / 1000, y: Math.round(clamp01(y) * 1000) / 1000 };
    if (focus.x !== 0.5 || focus.y !== 0.5) out[id] = focus;
  }
  return out;
}

/** Reads per-platform captions; an empty one means "use the main caption", so it is dropped. */
export function readCaptions(value: unknown): Partial<Record<Platform, string>> {
  const out: Partial<Record<Platform, string>> = {};
  if (typeof value !== "object" || value === null || Array.isArray(value)) return out;
  const record = value as Record<string, unknown>;
  for (const platform of PLATFORMS) {
    const text = record[platform];
    if (typeof text === "string" && text.trim()) out[platform] = text.slice(0, 4000);
  }
  return out;
}

/** Reads a pin's title and link; null when neither is there. The link must be a web address. */
export function readPin(value: unknown): { title: string; link: string } | null {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return null;
  const v = value as Record<string, unknown>;
  const title = typeof v.title === "string" ? v.title.replace(/\s+/g, " ").trim().slice(0, PIN_TITLE_LIMIT) : "";
  const link = cleanWebsite(v.link);
  return title || link ? { title, link } : null;
}

/** Reads a Google update's button and where it goes; null when there's no known button. */
export function readLocal(value: unknown): { button: GoogleButton; link: string } | null {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return null;
  const v = value as Record<string, unknown>;
  const button = GOOGLE_BUTTONS.find((b) => b === v.button);
  if (!button) return null;
  return { button, link: button === "CALL" ? "" : cleanWebsite(v.link) };
}

/** The words that go to a platform: its own caption when written, otherwise the main one. */
export function captionFor(
  draft: Pick<CarouselDraft, "postCaption" | "captions"> | null | undefined,
  platform: Platform,
): string {
  const own = draft?.captions?.[platform];
  return own && own.trim() ? own : (draft?.postCaption ?? "");
}

/**
 * A first go at a caption that fits a short platform: whole sentences from
 * the start while they fit, hashtags kept only if there is room. The
 * photographer edits it from there.
 */
export function fitCaption(text: string, limit: number): string {
  const trimmed = text.trim();
  if ([...trimmed].length <= limit) return trimmed;
  const tags = (trimmed.match(/(^|\s)#[\p{L}\p{N}_]+/gu) ?? []).map((t) => t.trim());
  const words = trimmed.replace(/(^|\s)#[\p{L}\p{N}_]+/gu, " ").replace(/[ \t]+/g, " ").trim();
  const sentences = words.match(/[^.!?\n]+[.!?]*["')\]]*\s*/g) ?? [words];
  let out = "";
  for (const sentence of sentences) {
    const next = (out + sentence).trimEnd();
    if ([...next].length > limit) break;
    out = next + (sentence.endsWith("\n") ? "\n" : " ");
  }
  out = out.trim();
  if (!out) {
    // One long sentence: cut at a word and close with an ellipsis.
    const chars = [...words].slice(0, limit - 1).join("");
    const space = chars.lastIndexOf(" ");
    out = `${(space > limit / 2 ? chars.slice(0, space) : chars).replace(/[\s,;:–-]+$/, "")}…`;
  }
  for (const tag of tags) {
    if ([...`${out} ${tag}`].length > limit) break;
    out = `${out}${out.includes("#") ? " " : "\n\n"}${tag}`;
  }
  return out;
}

/** The platforms whose main caption is too long, so they need words of their own. */
export function needsOwnCaption(draft: Pick<CarouselDraft, "postCaption" | "captions">, platform: Platform): boolean {
  return [...captionFor(draft, platform).trim()].length > PLATFORM_RULES[platform].limit;
}

/**
 * The part of a photo a frame keeps, in the photo's own pixels. Matches CSS
 * `object-fit: cover` with `object-position: x% y%`, so the preview and the
 * cropped file agree.
 */
export function cropBox(width: number, height: number, ratio: number, focus: PhotoFocus): { sx: number; sy: number; sw: number; sh: number } {
  let sw = width;
  let sh = width / ratio;
  if (sh > height) {
    sh = height;
    sw = height * ratio;
  }
  sw = Math.round(sw);
  sh = Math.round(sh);
  return { sx: Math.round((width - sw) * clamp01(focus.x)), sy: Math.round((height - sh) * clamp01(focus.y)), sw, sh };
}
