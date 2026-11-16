import { badRequest } from "@/lib/errors";
import { handle } from "@/lib/http";
import { addPhoto } from "@/lib/store";

type Context = { params: Promise<{ id: string }> };

export const POST = handle(async (request: Request, { params }: Context) => {
  const { id } = await params;
  let form: FormData;
  try {
    form = await request.formData();
  } catch {
    throw badRequest("Send the photo as a file upload.");
  }
  const file = form.get("photo");
  if (!(file instanceof File)) throw badRequest("No photo was attached.");
  const project = await addPhoto(id, {
    bytes: Buffer.from(await file.arrayBuffer()),
    mimeType: file.type,
    originalName: file.name || "photo",
  });
  return Response.json({ project }, { status: 201 });
});
