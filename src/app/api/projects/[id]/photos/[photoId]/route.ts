import { handle } from "@/lib/http";
import { readPhoto, removePhoto } from "@/lib/store";

type Context = { params: Promise<{ id: string; photoId: string }> };

/** ?size=thumb returns the small on-screen version when the photo has one. */
export const GET = handle(async (request: Request, { params }: Context) => {
  const { id, photoId } = await params;
  const size = new URL(request.url).searchParams.get("size") === "thumb" ? "thumb" : "full";
  const { bytes, mimeType } = await readPhoto(id, photoId, size);
  return new Response(new Uint8Array(bytes), {
    headers: {
      "Content-Type": mimeType,
      "Cache-Control": "private, max-age=3600",
      // Opened on its own, a photo can never run anything as this site.
      "Content-Security-Policy": "default-src 'none'; sandbox",
      "X-Content-Type-Options": "nosniff",
    },
  });
});

/** Removes a photo from the shoot. */
export const DELETE = handle(async (_request: Request, { params }: Context) => {
  const { id, photoId } = await params;
  return Response.json({ project: await removePhoto(id, photoId) });
});
