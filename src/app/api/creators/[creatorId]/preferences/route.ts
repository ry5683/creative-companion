import { handle, readJson } from "@/lib/http";
import { addPreference } from "@/lib/learning";

type Context = { params: Promise<{ creatorId: string }> };

/** Add a habit you wrote yourself (Teach me → Add a habit). Body: { text, appliesTo? }. */
export const POST = handle(async (request: Request, { params }: Context) => {
  const { creatorId } = await params;
  const body = await readJson(request);
  return Response.json({ preference: await addPreference(creatorId, body.text, body.appliesTo) });
});
