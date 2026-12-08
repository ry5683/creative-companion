/**
 * Starting a shoot from a client gallery (Pixieset, Pic-Time, ShootProof and
 * the like). Shared by the browser and the server.
 *
 * What the app does, and why only this: none of these services offers an
 * open way for another app to read a photographer's galleries. Pixieset has
 * no public API, Pic-Time's API is for approved partners only, and
 * ShootProof's API needs an app the company registers by hand. So the app
 * never signs in to a gallery or scrapes its photos. It reads only what any
 * link preview reads (the gallery's public title, see lib/galleryServer.ts),
 * and the photographer downloads the photos they want from the service as a
 * ZIP and drops it in (lib/zip.ts opens it in the browser).
 */

/** A gallery service we know by its web address. "other" is any other gallery site. */
export type GalleryService =
  | "pixieset"
  | "pictime"
  | "shootproof"
  | "smugmug"
  | "zenfolio"
  | "cloudspot"
  | "other";

export interface GalleryLink {
  /** The link as cleaned up: https, no login details. */
  url: string;
  service: GalleryService;
  /** The gallery's own title, when it could be read. */
  title?: string;
}

/** What New shoot shows for a pasted link (from POST /api/gallery). */
export interface GalleryPreview extends GalleryLink {
  /** The service's name to show ("Pixieset", or "Your gallery"). */
  serviceName: string;
  /** How to download the photos from that service. */
  download: string;
  /** False when the page couldn't be opened; the link still works. */
  read: boolean;
}

interface ServiceInfo {
  name: string;
  /** Matches the end of the gallery's host name. */
  hosts: string[];
  /** How to get the photos out, in the service's own words where we can. */
  download: string;
}

export const GALLERY_SERVICES: Record<GalleryService, ServiceInfo> = {
  pixieset: {
    name: "Pixieset",
    hosts: ["pixieset.com"],
    download:
      "Open the collection in Pixieset, select the photos you'd post (or a whole set), and download them.",
  },
  pictime: {
    name: "Pic-Time",
    hosts: ["pic-time.com"],
    download:
      "Open the gallery in Pic-Time, select the photos you'd post (or a whole scene), and download them.",
  },
  shootproof: {
    name: "ShootProof",
    hosts: ["shootproof.com"],
    download:
      "Open the gallery in ShootProof, select the photos you'd post (or an album), and download them.",
  },
  smugmug: {
    name: "SmugMug",
    hosts: ["smugmug.com"],
    download:
      "Open the gallery in SmugMug, select the photos you'd post, and download them.",
  },
  zenfolio: {
    name: "Zenfolio",
    hosts: ["zenfolio.com"],
    download:
      "Open the gallery in Zenfolio, select the photos you'd post, and download them.",
  },
  cloudspot: {
    name: "CloudSpot",
    hosts: ["cloudspot.io"],
    download:
      "Open the gallery in CloudSpot, select the photos you'd post, and download them.",
  },
  other: {
    name: "Your gallery",
    hosts: [],
    download:
      "Open the gallery, select the photos you'd post, and download them.",
  },
};

/** The longest link kept, and the longest gallery title. */
const MAX_URL = 500;
export const MAX_GALLERY_TITLE = 120;

/** Which service a host name belongs to. */
export function serviceOf(host: string): GalleryService {
  const h = host.toLowerCase().replace(/\.$/, "");
  for (const [id, info] of Object.entries(GALLERY_SERVICES) as [
    GalleryService,
    ServiceInfo,
  ][]) {
    if (info.hosts.some((d) => h === d || h.endsWith(`.${d}`))) return id;
  }
  return "other";
}

/**
 * Reads a pasted gallery link: adds https:// when it's missing, refuses
 * anything that isn't a plain web address, and drops login details. Returns
 * null for something that isn't a link.
 */
export function readGalleryLink(
  value: unknown,
): { url: URL; service: GalleryService } | null {
  if (typeof value !== "string") return null;
  const typed = value.trim().slice(0, MAX_URL);
  if (!typed || /\s/.test(typed)) return null;
  let url: URL;
  try {
    url = new URL(
      /^[a-z][a-z0-9+.-]*:/i.test(typed) ? typed : `https://${typed}`,
    );
  } catch {
    return null;
  }
  if (url.protocol !== "https:" && url.protocol !== "http:") return null;
  // A gallery link has a real host name, with a dot in it.
  if (!url.hostname.includes(".") || url.username || url.password) return null;
  url.protocol = "https:";
  url.hash = "";
  return { url, service: serviceOf(url.hostname) };
}

const cleanTitle = (value: string) =>
  value
    .replace(/[<>]/g, "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, MAX_GALLERY_TITLE);

/**
 * The gallery's title from its preview tags, without the studio's name the
 * services add ("Sarah & Tom | Bright Studio" becomes "Sarah & Tom").
 */
export function galleryTitle(
  title: string | null,
  siteName: string | null,
): string {
  let t = cleanTitle(title ?? "");
  const site = cleanTitle(siteName ?? "");
  if (site && t.toLowerCase() !== site.toLowerCase()) {
    for (const sep of [" | ", " - ", " – ", " — ", " · "]) {
      const end = `${sep}${site}`.toLowerCase();
      if (t.toLowerCase().endsWith(end))
        t = t.slice(0, t.length - end.length).trim();
      const start = `${site}${sep}`.toLowerCase();
      if (t.toLowerCase().startsWith(start)) t = t.slice(start.length).trim();
    }
  }
  // The service's own name alone isn't a gallery title.
  if (
    Object.values(GALLERY_SERVICES).some(
      (s) => s.name.toLowerCase() === t.toLowerCase(),
    )
  )
    return "";
  return t;
}

/**
 * A name from the link itself, for when the page can't be read:
 * "studio.pixieset.com/sarahandtom-wedding/" gives "Sarahandtom Wedding".
 * Number-only paths (ShootProof's) give nothing.
 */
export function titleFromPath(url: URL): string {
  const skip = new Set([
    "gallery",
    "galleries",
    "g",
    "client",
    "clients",
    "collection",
    "collections",
    "album",
    "albums",
    "photos",
    "share",
    "invite",
  ]);
  const parts = url.pathname
    .split("/")
    .map((p) =>
      decodeURIComponent(p.replace(/%(?![0-9a-f]{2})/gi, "")).replace(
        /^-+/,
        "",
      ),
    )
    .filter(
      (p) =>
        p &&
        !skip.has(p.toLowerCase()) &&
        /[a-z]/i.test(p) &&
        !/^[a-f0-9-]{16,}$/i.test(p),
    );
  const slug = parts[0];
  if (!slug) return "";
  return cleanTitle(
    slug.replace(/[-_+.]+/g, " ").replace(/\b\w/g, (c) => c.toUpperCase()),
  );
}

/** A saved gallery link on a shoot, as read back from storage or a request. */
export function readSavedGallery(value: unknown): GalleryLink | undefined {
  if (typeof value !== "object" || value === null) return undefined;
  const v = value as Record<string, unknown>;
  const link = readGalleryLink(v.url);
  if (!link) return undefined;
  const title = typeof v.title === "string" ? cleanTitle(v.title) : "";
  return {
    url: link.url.toString(),
    service: link.service,
    ...(title ? { title } : {}),
  };
}

/* ------------------------------------------------------- photos from a ZIP */

const PHOTO_TYPES: Record<string, string> = {
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  png: "image/png",
  webp: "image/webp",
  heic: "image/heic",
  heif: "image/heif",
  dng: "image/x-adobe-dng",
};

/** The photo type for a file name in a ZIP, or null for anything else (and the Mac's hidden extras). */
export function photoTypeOf(path: string): string | null {
  const name = path.split("/").pop() ?? "";
  if (!name || name.startsWith(".") || path.startsWith("__MACOSX/"))
    return null;
  const ext = name.split(".").pop()?.toLowerCase() ?? "";
  return PHOTO_TYPES[ext] ?? null;
}

/** Sorts file names the way people read them: "IMG_2" before "IMG_10". */
export const byName = (a: string, b: string) =>
  a.localeCompare(b, undefined, { numeric: true, sensitivity: "base" });

/**
 * Up to `room` items spread evenly from first to last, so a big gallery
 * still tells the whole day (getting ready to the last dance), in order.
 */
export function spreadPick<T>(list: T[], room: number): T[] {
  if (room <= 0) return [];
  if (list.length <= room) return list;
  if (room === 1) return [list[0]];
  return Array.from(
    { length: room },
    (_, i) => list[Math.round((i * (list.length - 1)) / (room - 1))],
  );
}
