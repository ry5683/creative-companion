import { handle } from "@/lib/http";
import { readPhoto, removePhoto } from "@/lib/store";

type Context = { params: Promise<{ id: string; photoId: string }> };

export const GET = handle(async (_request: Request, { params }: Context) => {
  const { id, photoId } = await params;
  const { bytes, photo } = await readPhoto(id, photoId);
  return new Response(new Uint8Array(bytes), {
    headers: { "Content-Type": photo.mimeType, "Cache-Control": "private, max-age=3600" },
  });
});

export const DELETE = handle(async (_request: Request, { params }: Context) => {
  const { id, photoId } = await params;
  return Response.json({ project: await removePhoto(id, photoId) });
});
