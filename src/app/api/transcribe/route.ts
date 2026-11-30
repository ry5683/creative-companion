import { badRequest } from "@/lib/errors";
import { handle, readForm } from "@/lib/http";
import { audioTooLarge, maxAudioBytes, transcribeAudio } from "@/lib/voice";

/** AI calls can take a minute or more (and one retry); hosts stop functions sooner by default. */
export const maxDuration = 300;

/**
 * A spoken command outside a shoot (the home page: "new shoot, Maya and
 * Jordan"). Transcribed and returned; the audio is held for this request only.
 */
export const POST = handle(async (request: Request) => {
  const form = await readForm(request, maxAudioBytes() + 64 * 1024, audioTooLarge());
  const file = form.get("audio");
  if (!(file instanceof File)) throw badRequest("No recording was attached.");
  const transcript = await transcribeAudio(null, { bytes: Buffer.from(await file.arrayBuffer()), mimeType: file.type });
  return Response.json({ transcript });
});
