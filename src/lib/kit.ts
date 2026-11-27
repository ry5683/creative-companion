/**
 * The post kit: everything a phone needs to post a shoot's social post,
 * reached by a QR code from the computer. Shared by the server (which makes
 * kits) and the kit page (which opens them).
 */
import { cleanPlatforms, type Platform } from "./platforms";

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
  return {
    v: 1,
    name: kit.name.slice(0, 200),
    caption: kit.caption.slice(0, 4000),
    platforms: cleanPlatforms(kit.platforms),
    photos: photos.slice(0, 20),
    expiresAt: kit.expiresAt,
  };
}
