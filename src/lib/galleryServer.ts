import type { LookupFunction } from "node:net";
import { badRequest } from "./errors";
import {
  GALLERY_SERVICES,
  galleryTitle,
  readGalleryLink,
  titleFromPath,
  type GalleryPreview,
} from "./gallery";
import { fetchPublicPage } from "./site/fetchSite";
import { meta } from "./site/read";

/**
 * Reads a pasted client gallery link on the server, the way a chat app
 * builds a link preview: one request for the public page, and only its
 * title tags are read. No sign-in, no photos, nothing behind a password
 * (see lib/gallery.ts for why). When the page can't be read (private, or
 * built only in the browser), the name comes from the link itself.
 */

/** The top of the page is enough for its preview tags. */
const MAX_PAGE = 300_000;

/** The page's <title>, with the common character codes turned back into characters. */
function pageTitle(html: string): string | null {
  const raw = /<title[^>]*>([^<]*)<\/title>/i.exec(html)?.[1];
  if (raw === undefined) return null;
  return raw
    .replace(/&amp;/g, "&")
    .replace(/&quot;/g, '"')
    .replace(/&#0?39;|&apos;/g, "'")
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n) % 0x110000));
}

export async function previewGallery(
  value: unknown,
  via: { lookup?: LookupFunction; port?: number } = {},
): Promise<GalleryPreview> {
  const link = readGalleryLink(value);
  if (!link)
    throw badRequest(
      "Paste the gallery's link, like yourstudio.pixieset.com/sarahandtom.",
    );
  const { url, service } = link;
  let title = "";
  let read = false;
  try {
    const page = await fetchPublicPage(url, MAX_PAGE, via);
    const raw =
      meta(page.html, "og:title") ??
      meta(page.html, "twitter:title") ??
      pageTitle(page.html);
    title = galleryTitle(raw, meta(page.html, "og:site_name"));
    read = true;
  } catch {
    // Unreachable or private: carry on with the link alone.
  }
  title ||= titleFromPath(url);
  const info = GALLERY_SERVICES[service];
  return {
    url: url.toString(),
    service,
    ...(title ? { title } : {}),
    serviceName: info.name,
    download: info.download,
    read,
  };
}
