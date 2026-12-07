import { handle, readJson } from "@/lib/http";
import { cancelPost, movePost } from "@/lib/social/publishServer";

type Context = { params: Promise<{ id: string }> };
const noStore = { headers: { "Cache-Control": "no-store" } };

/** A new time ("now" to send it straight away), new words, or another try for a post that didn't go out. */
export const PATCH = handle(async (request: Request, { params }: Context) => {
  const { id } = await params;
  const body = await readJson(request);
  return Response.json(await movePost(id, body.at, body.text), noStore);
});

/** Takes a post off the calendar, if it hasn't gone out. */
export const DELETE = handle(async (_request: Request, { params }: Context) => {
  const { id } = await params;
  return Response.json(await cancelPost(id), noStore);
});
