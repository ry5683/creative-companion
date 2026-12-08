import { handle } from "@/lib/http";
import { readDisplayOriginal, readPhoto, removePhoto } from "@/lib/store";

type Context = { params: Promise<{ id: string; photoId: string }> };

/**
 * ?size=thumb returns the small on-screen version when the photo has one.
 * ?size=display returns the sharpest version for the post previews: the
 * original when the browser can show it, else the working copy.
 */
export const GET = handle(async (request: Request, { params }: Context) => {
  const { id, photoId } = await params;
  const asked = new URL(request.url).searchParams.get("size");
  if (asked === "display") {
    const original = await readDisplayOriginal(id, photoId);
    if (original && "link" in original) return Response.redirect(original.link, 302);
    if (original) return photoResponse(original.bytes, original.mimeType);
  }
  const { bytes, mimeType } = await readPhoto(id, photoId, asked === "thumb" ? "thumb" : "full");
  return photoResponse(bytes, mimeType);
});

function photoResponse(bytes: Buffer, mimeType: string): Response {
  return new Response(new Uint8Array(bytes), {
    headers: {
      "Content-Type": mimeType,
      "Cache-Control": "private, max-age=3600",
      // Opened on its own, a photo can never run anything as this site.
      "Content-Security-Policy": "default-src 'none'; sandbox",
      "X-Content-Type-Options": "nosniff",
    },
  });
}

/** Removes a photo from the shoot. */
export const DELETE = handle(async (_request: Request, { params }: Context) => {
  const { id, photoId } = await params;
  return Response.json({ project: await removePhoto(id, photoId) });
});
