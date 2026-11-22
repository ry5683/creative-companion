import { deleteCreator } from "@/lib/deletion";
import { handle } from "@/lib/http";

type Context = { params: Promise<{ creatorId: string }> };

/** Deletes a creator with no weddings, with their brand voice and learning. */
export const DELETE = handle(async (_request: Request, { params }: Context) => {
  const { creatorId } = await params;
  await deleteCreator(creatorId);
  return Response.json({ ok: true });
});
