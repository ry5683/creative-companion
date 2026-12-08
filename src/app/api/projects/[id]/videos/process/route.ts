import { badRequest } from "@/lib/errors";
import { handle, readJson } from "@/lib/http";
import { processUploadedVideo } from "@/lib/videoProcess";
import { refuseOnSample } from "@/lib/sampleShoot";

export const maxDuration = 300;

type Context = { params: Promise<{ id: string }> };

/**
 * Extracts a poster frame, duration, and spoken audio transcript for an
 * uploaded video original (so TikTok scripts & captions summarize it).
 */
export const POST = handle(async (request: Request, { params }: Context) => {
  const { id } = await params;
  await refuseOnSample(id);
  const body = await readJson(request);
  const photoId = typeof body.photoId === "string" ? body.photoId : "";
  if (!photoId) throw badRequest("Which video?");
  const project = await processUploadedVideo(id, photoId);
  return Response.json({ project });
});
