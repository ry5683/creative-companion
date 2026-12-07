import { handle, readJson } from "@/lib/http";
import { photoTargets } from "@/lib/social/publishServer";

/** Where to upload a post's photos, cropped to its frame, before scheduling it (Studio). */
export const POST = handle(async (request: Request) => {
  const body = await readJson(request);
  return Response.json({ photos: await photoTargets(body.projectId, body.count) });
});
