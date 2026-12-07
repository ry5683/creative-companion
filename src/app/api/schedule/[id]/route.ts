import { handle, readJson } from "@/lib/http";
import { approvePost, cancelPost, editPost, markPostedByHand, movePost } from "@/lib/social/publishServer";

type Context = { params: Promise<{ id: string }> };
const noStore = { headers: { "Cache-Control": "no-store" } };

/**
 * Changes a post that hasn't gone out:
 * - `{ action: "approve", text? }`: Post it, for a post that asked first.
 * - `{ action: "posted", url? }`: a by-hand post was posted by the person.
 * - `{ text }` alone: new words, same time.
 * - `{ at, text? }`: a new time ("now" to send it straight away), or another try for a post that didn't go out.
 */
export const PATCH = handle(async (request: Request, { params }: Context) => {
  const { id } = await params;
  const body = await readJson(request);
  if (body.action === "approve") return Response.json(await approvePost(id, body.text), noStore);
  if (body.action === "posted") return Response.json(await markPostedByHand(id, body.url), noStore);
  if (body.at === undefined && typeof body.text === "string") return Response.json(await editPost(id, body.text), noStore);
  return Response.json(await movePost(id, body.at, body.text), noStore);
});

/** Takes a post off the calendar, if it hasn't gone out. */
export const DELETE = handle(async (_request: Request, { params }: Context) => {
  const { id } = await params;
  return Response.json(await cancelPost(id), noStore);
});
