/**
 * The post kit: everything a phone needs to post a shoot's social post,
 * reached by a QR code from the computer. Shared by the server (which makes
 * kits) and the kit page (which opens them).
 */
import { coverPhotoOf, coverWords, isCamera, isRole } from "./beats";
import { cleanPlatforms, type Platform } from "./platforms";
import { readCaptions, readFrame } from "./postFrame";
import { readCredits, type Credit } from "./credits";
import type { BeatRole, CameraMove, PhotoFocus, PostFrame, Project } from "./types";

/** How long a kit link works. */
export const KIT_HOURS = 48;

export interface PostKit {
  v: 1;
  /** The shoot's name, as a heading for the photographer. */
  name: string;
  caption: string;
  platforms: Platform[];
  /** Links to the post's photos, in posting order. They expire with the kit. */
  photos: string[];
  expiresAt: string;
  /** How the photos are cropped before they go to the app. Missing in older kits: portrait, centered. */
  frame?: PostFrame;
  /** Where each photo is cropped, in the same order as `photos`. */
  focus?: PhotoFocus[];
  /** Words of its own for a platform, where the main caption doesn't fit. */
  captions?: Partial<Record<Platform, string>>;
  /** The shoot's vendor credits, added to the end of each platform's words (lib/credits.ts). */
  credits?: Credit[];
  /** The reel, when written: its photos in shot order, caption, and what to say over each shot. */
  reel?: KitReel;
  /** The blog post, when written, to copy into the website. */
  blog?: { title: string; body: string };
}

export interface KitReel {
  caption: string;
  music: string;
  photos: string[];
  /** One line per shot: on-screen text and what to say, and (newer kits) its role, camera move and sound cue. */
  script: KitBeat[];
  /** The opening line on screen. Missing in kits made before it was carried. */
  hook?: string;
  /** The cover's photo link and the words on it. */
  cover?: { photo?: string; text: string };
  /** Burn the voiceover in as captions. */
  captions?: boolean;
}

export interface KitBeat {
  text: string;
  voiceover: string;
  seconds: number;
  role?: BeatRole;
  camera?: CameraMove;
  sound?: string;
  /** Which of the reel's photos this beat shows (an index into `photos`), when it has one. */
  photo?: number;
}

const UUID = "[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}";
const KIT_PATH = new RegExp(`^${UUID}/${UUID}$`, "i");
const TOKEN = /^[A-Za-z0-9._-]{20,2048}$/;

/** The kit page's address for a stored kit: where it is, and the token that opens it. */
export function kitPagePath(storagePath: string, token: string): string {
  const where = storagePath.replace(/\.json$/, "");
  return `/kit?k=${encodeURIComponent(where)}&t=${encodeURIComponent(token)}`;
}

/** Reads the kit page's address back; null when it is not a well-formed kit link. */
export function readKitParams(k: string | null, t: string | null): { path: string; token: string } | null {
  if (!k || !t || !KIT_PATH.test(k) || !TOKEN.test(t)) return null;
  return { path: `${k}.json`, token: t };
}

/**
 * Checks a downloaded kit before showing it: the right shape, and photo
 * links only to the app's own photo storage.
 */
export function parseKit(value: unknown, photoOrigin: string): PostKit | null {
  if (typeof value !== "object" || value === null) return null;
  const kit = value as Record<string, unknown>;
  if (kit.v !== 1 || typeof kit.name !== "string" || typeof kit.caption !== "string") return null;
  if (typeof kit.expiresAt !== "string" || !Array.isArray(kit.photos)) return null;
  const prefix = `${photoOrigin.replace(/\/$/, "")}/storage/v1/object/sign/photos/`;
  const photos = kit.photos.filter((url): url is string => typeof url === "string" && url.startsWith(prefix));
  if (photos.length !== kit.photos.length) return null;
  const str = (value: unknown, max: number) => (typeof value === "string" ? value.slice(0, max) : "");
  let reel: KitReel | undefined;
  if (typeof kit.reel === "object" && kit.reel !== null) {
    const r = kit.reel as Record<string, unknown>;
    const reelPhotos = Array.isArray(r.photos) ? r.photos.filter((url): url is string => typeof url === "string" && url.startsWith(prefix)) : [];
    if (Array.isArray(r.photos) && reelPhotos.length !== r.photos.length) return null;
    const photos = reelPhotos.slice(0, 12);
    // Older kits have only text, voiceover and seconds per line: the rest is optional.
    reel = {
      caption: str(r.caption, 2200),
      music: str(r.music, 600),
      photos,
      script: (Array.isArray(r.script) ? r.script : []).slice(0, 12).map((line) => {
        const l = (typeof line === "object" && line !== null ? line : {}) as Record<string, unknown>;
        const beat: KitBeat = { text: str(l.text, 120), voiceover: str(l.voiceover, 400), seconds: typeof l.seconds === "number" ? l.seconds : 0 };
        if (isRole(l.role)) beat.role = l.role;
        if (isCamera(l.camera)) beat.camera = l.camera;
        const sound = str(l.sound, 160);
        if (sound) beat.sound = sound;
        if (Number.isInteger(l.photo) && (l.photo as number) >= 0 && (l.photo as number) < photos.length) beat.photo = l.photo as number;
        return beat;
      }),
    };
    const hook = str(r.hook, 200);
    if (hook) reel.hook = hook;
    if (r.captions === true) reel.captions = true;
    if (typeof r.cover === "object" && r.cover !== null) {
      const c = r.cover as Record<string, unknown>;
      if (c.photo !== undefined && !(typeof c.photo === "string" && c.photo.startsWith(prefix))) return null;
      const cover = { ...(typeof c.photo === "string" ? { photo: c.photo } : {}), text: str(c.text, 200) };
      if (cover.photo || cover.text) reel.cover = cover;
    }
  }
  let blog: PostKit["blog"];
  if (typeof kit.blog === "object" && kit.blog !== null) {
    const b = kit.blog as Record<string, unknown>;
    blog = { title: str(b.title, 300), body: str(b.body, 20000) };
  }
  const frame = readFrame(kit.frame);
  let focus: PhotoFocus[] | undefined;
  if (Array.isArray(kit.focus) && kit.focus.length === kit.photos.length) {
    focus = kit.focus.slice(0, 20).map((f) => {
      const r = (typeof f === "object" && f !== null ? f : {}) as Record<string, unknown>;
      const at = (n: unknown) => (typeof n === "number" && Number.isFinite(n) ? Math.min(1, Math.max(0, n)) : 0.5);
      return { x: at(r.x), y: at(r.y) };
    });
  }
  const captions = readCaptions(kit.captions);
  let n = 0;
  const credits = readCredits(kit.credits, () => `credit-${++n}`);
  return {
    v: 1,
    name: kit.name.slice(0, 200),
    caption: kit.caption.slice(0, 4000),
    platforms: cleanPlatforms(kit.platforms),
    photos: photos.slice(0, 20),
    expiresAt: kit.expiresAt,
    ...(frame ? { frame } : {}),
    ...(focus ? { focus } : {}),
    ...(Object.keys(captions).length ? { captions } : {}),
    ...(credits.length ? { credits } : {}),
    ...(reel ? { reel } : {}),
    ...(blog ? { blog } : {}),
  };
}

/** How the post's photos are framed, its per-platform words and vendor credits, for a kit whose photos follow `photoIds`. */
export function kitFraming(project: Project, photoIds: string[]): Pick<PostKit, "frame" | "focus" | "captions" | "credits"> {
  const c = project.carousel;
  if (!c) return {};
  return {
    ...(project.credits?.length ? { credits: project.credits.map((credit) => ({ ...credit })) } : {}),
    ...(c.frame ? { frame: c.frame } : {}),
    ...(c.focus && photoIds.some((id) => c.focus![id]) ? { focus: photoIds.map((id) => c.focus![id] ?? { x: 0.5, y: 0.5 }) } : {}),
    ...(c.captions && Object.keys(c.captions).length ? { captions: { ...c.captions } } : {}),
  };
}

/** The reel and blog parts of a kit, from a shoot's drafts; photo links come from `link`. */
export async function kitExtras(
  project: Project,
  link: (photoId: string) => Promise<string | null>,
): Promise<Pick<PostKit, "reel" | "blog">> {
  const out: Pick<PostKit, "reel" | "blog"> = {};
  if (project.reel) {
    const r = project.reel;
    const photos: string[] = [];
    const script: KitBeat[] = [];
    for (const shot of r.shots) {
      const url = shot.photoId ? await link(shot.photoId) : null;
      if (url) photos.push(url);
      script.push({
        text: shot.text,
        voiceover: shot.voiceover,
        seconds: shot.seconds,
        ...(shot.role ? { role: shot.role } : {}),
        ...(shot.camera ? { camera: shot.camera } : {}),
        ...(shot.sound ? { sound: shot.sound } : {}),
        ...(url ? { photo: photos.length - 1 } : {}),
      });
    }
    const coverId = coverPhotoOf(r);
    const coverUrl = coverId ? await link(coverId) : null;
    out.reel = {
      caption: r.caption,
      music: r.music,
      photos,
      script,
      ...(r.hook ? { hook: r.hook } : {}),
      ...(coverUrl || coverWords(r) ? { cover: { ...(coverUrl ? { photo: coverUrl } : {}), text: coverWords(r) } } : {}),
      ...(r.captions ? { captions: true } : {}),
    };
  }
  if (project.blog) out.blog = { title: project.blog.title, body: project.blog.body };
  return out;
}
