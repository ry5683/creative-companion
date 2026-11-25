import { badRequest } from "@/lib/errors";
import { handle, readForm } from "@/lib/http";
import { MAX_PHOTO_BYTES, MAX_THUMB_BYTES, addPhoto } from "@/lib/store";

type Context = { params: Promise<{ id: string }> };

export const POST = handle(async (request: Request, { params }: Context) => {
  const { id } = await params;
  // The photo, its optional thumbnail, and a little room for the form around them.
  const form = await readForm(
    request,
    MAX_PHOTO_BYTES + MAX_THUMB_BYTES + 64 * 1024,
    "That photo is too large. Photos can be up to 5 MB.",
  );
  const file = form.get("photo");
  if (!(file instanceof File)) throw badRequest("No photo was attached.");
  const thumb = form.get("thumb");
  const project = await addPhoto(
    id,
    {
      bytes: Buffer.from(await file.arrayBuffer()),
      mimeType: file.type,
      originalName: file.name || "photo",
    },
    thumb instanceof File ? { bytes: Buffer.from(await thumb.arrayBuffer()), mimeType: thumb.type } : undefined,
  );
  return Response.json({ project }, { status: 201 });
});
