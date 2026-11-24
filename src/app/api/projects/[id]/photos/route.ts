import { badRequest } from "@/lib/errors";
import { handle, readForm } from "@/lib/http";
import { MAX_PHOTO_BYTES, addPhoto } from "@/lib/store";

type Context = { params: Promise<{ id: string }> };

export const POST = handle(async (request: Request, { params }: Context) => {
  const { id } = await params;
  // The photo plus a little room for the form around it.
  const form = await readForm(request, MAX_PHOTO_BYTES + 64 * 1024, "That photo is too large. Photos can be up to 5 MB.");
  const file = form.get("photo");
  if (!(file instanceof File)) throw badRequest("No photo was attached.");
  const project = await addPhoto(id, {
    bytes: Buffer.from(await file.arrayBuffer()),
    mimeType: file.type,
    originalName: file.name || "photo",
  });
  return Response.json({ project }, { status: 201 });
});
