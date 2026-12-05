import { BEAT_ROLES, CAMERA_MOVES, type BeatRole, type CameraMove, type ReelContent, type ReelShot } from "./types";

/**
 * TikTok beats: what each one is for, how its photo moves, and the sound
 * cue. Shared by the server (reading what Claude wrote, and edits) and the
 * page (the 9:16 preview and the script). Ported from the prototype's
 * TikTok (v20: roles, camera moves, sound cues, burned-in captions).
 */

export const ROLE_NAMES: Record<BeatRole, string> = {
  hook: "Hook",
  setup: "Setup",
  story: "Story",
  build: "Build",
  twist: "Twist",
  payoff: "Payoff",
  cta: "Call to action",
  loop: "Loop",
};

export const CAMERA_NAMES: Record<CameraMove, string> = {
  punch: "Punch in on the cut",
  push: "Slow push in",
  pull: "Slow pull out",
  panRight: "Pan right",
  panLeft: "Pan left",
  drift: "Gentle drift",
};

export function isRole(value: unknown): value is BeatRole {
  return typeof value === "string" && (BEAT_ROLES as readonly string[]).includes(value);
}

export function isCamera(value: unknown): value is CameraMove {
  return typeof value === "string" && (CAMERA_MOVES as readonly string[]).includes(value);
}

/** Loose names Claude might use ("call to action", "pan right") to ours. */
function normal(value: unknown): string {
  return typeof value === "string" ? value.trim().toLowerCase().replace(/[^a-z]+/g, "") : "";
}

export function readRole(value: unknown): BeatRole | undefined {
  const v = normal(value);
  if (v === "calltoaction") return "cta";
  return BEAT_ROLES.find((r) => r.toLowerCase() === v);
}

export function readCamera(value: unknown): CameraMove | undefined {
  const v = normal(value);
  const alias: Record<string, CameraMove> = { punchin: "punch", pushin: "push", pullout: "pull", panr: "panRight", panl: "panLeft" };
  return (Object.hasOwn(alias, v) ? alias[v] : undefined) ?? CAMERA_MOVES.find((c) => c.toLowerCase() === v);
}

/** The optional beat fields from untrusted input, leaving out what isn't set. */
export function readBeatExtras(entry: Record<string, unknown>): Pick<ReelShot, "role" | "camera" | "sound"> {
  const out: Pick<ReelShot, "role" | "camera" | "sound"> = {};
  const role = readRole(entry.role);
  const camera = readCamera(entry.camera);
  const sound = typeof entry.sound === "string" ? entry.sound.trim().slice(0, 160) : "";
  if (role) out.role = role;
  if (camera) out.camera = camera;
  if (sound) out.sound = sound;
  return out;
}

/** When each beat starts, in seconds. */
export function beatStarts(shots: ReelShot[]): number[] {
  let at = 0;
  return shots.map((s) => {
    const start = at;
    at += s.seconds;
    return start;
  });
}

/**
 * How the photo sits at `u` (0 to 1) through its beat: a scale and a
 * sideways shift in percent. A punch lands big on the cut and settles.
 */
export function cameraAt(camera: CameraMove | undefined, u: number): { scale: number; x: number } {
  switch (camera) {
    case "punch":
      return { scale: 1.2 - 0.07 * Math.min(1, u * 5), x: 0 };
    case "push":
      return { scale: 1.04 + 0.16 * u, x: 0 };
    case "pull":
      return { scale: 1.22 - 0.16 * u, x: 0 };
    case "panRight":
      return { scale: 1.2, x: -6 + 12 * u };
    case "panLeft":
      return { scale: 1.2, x: 6 - 12 * u };
    default:
      return { scale: 1.1 + 0.03 * Math.sin(u * Math.PI), x: 1.5 * Math.sin(u * Math.PI * 2) };
  }
}

/** The cover's photo: the one chosen, else the first beat with a photo. */
export function coverPhotoOf(reel: Pick<ReelContent, "coverPhotoId" | "shots">): string | null {
  return reel.coverPhotoId ?? reel.shots.find((s) => s.photoId)?.photoId ?? null;
}

/**
 * A cover written before it had its own photo field names the photo inside
 * its words ("P1 with “Fog lifted”"). Returns the label and just the words,
 * or null for words alone.
 */
export function splitOldCover(cover: string | undefined): { label: string; words: string } | null {
  const named = /^\s*(P\d+)\b\s*(?:with|:|,|-|–|—)?\s*/i.exec(cover ?? "");
  if (!named || !cover) return null;
  const words = cover.slice(named[0].length).replace(/^[“"'‘]([\s\S]*)[”"'’]\.?$/, "$1").trim();
  return { label: named[1].toUpperCase(), words };
}

/** The words that go on the cover, without an older cover's photo label. */
export function coverWords(reel: Pick<ReelContent, "cover" | "coverPhotoId">): string {
  if (!reel.cover) return "";
  return reel.coverPhotoId ? reel.cover : (splitOldCover(reel.cover)?.words ?? reel.cover);
}
