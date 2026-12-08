import { badRequest } from "@/lib/errors";
import { handle, readForm } from "@/lib/http";
import { audioTooLarge, maxAudioBytes, transcribeAudio } from "@/lib/voice";
import { refuseOnSample } from "@/lib/sampleShoot";

/** AI calls can take a minute or more (and one retry); hosts stop functions sooner by default. */
export const maxDuration = 300;

type Context = { params: Promise<{ id: string }> };

/**
 * Receives a recording, has it transcribed and returns the transcript for
 * review. The audio is held in memory for the length of this request only.
 */
export const POST = handle(async (request: Request, { params }: Context) => {
  const { id } = await params;
  await refuseOnSample(id);
  const form = await readForm(request, maxAudioBytes() + 64 * 1024, audioTooLarge());
  const file = form.get("audio");
  if (!(file instanceof File)) throw badRequest("No recording was attached.");
  const transcript = await transcribeAudio(id, {
    bytes: Buffer.from(await file.arrayBuffer()),
    mimeType: file.type,
  });
  return Response.json({ transcript });
});
