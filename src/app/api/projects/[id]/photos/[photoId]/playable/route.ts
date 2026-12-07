import { handle, readJson } from "@/lib/http";
import { makePlayable } from "@/lib/playableVideo";
import { inlineMediaResponse } from "@/lib/serveMedia";
import { readPlayable } from "@/lib/store";

/** Converting a long 4K clip takes a while; this is the most a Hobby function may run. */
export const maxDuration = 300;

type Context = { params: Promise<{ id: string; photoId: string }> };

/**
 * A video's copy that plays in every browser (lib/playableVideo). POST
 * makes it, once, and answers with the shoot; `{ retry: true }` tries
 * again after a failure. GET plays it.
 */
export const POST = handle(async (request: Request, { params }: Context) => {
  const { id, photoId } = await params;
  const body = await readJson(request).catch(() => ({}) as Record<string, unknown>);
  return Response.json({ project: await makePlayable(id, photoId, { retry: body.retry === true }) });
});

export const GET = handle(async (request: Request, { params }: Context) => {
  const { id, photoId } = await params;
  const found = await readPlayable(id, photoId);
  if ("link" in found) return Response.redirect(found.link, 302);
  return inlineMediaResponse(request, new Uint8Array(found.bytes), found.mimeType, found.name);
});
