import { previewGallery } from "@/lib/galleryServer";
import { handle, readJson } from "@/lib/http";
import { perPersonLimit } from "@/lib/limits";

/**
 * Each read makes this server open a page on another site, so it is capped:
 * a photographer starts a few shoots from gallery links, not hundreds.
 */
const checkLimit = perPersonLimit(
  30,
  60 * 60 * 1000,
  "That's a lot of gallery links in one hour. Please try again a little later.",
);

/** Reads a client gallery link (Pixieset, Pic-Time, ShootProof...) for New shoot: its service and title. */
export const POST = handle(async (request: Request) => {
  const body = await readJson(request);
  checkLimit();
  return Response.json({ gallery: await previewGallery(body.url) });
});
