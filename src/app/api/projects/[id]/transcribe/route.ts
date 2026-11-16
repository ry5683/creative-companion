import { badRequest } from "@/lib/errors";
import { handle } from "@/lib/http";
import { transcribeAudio } from "@/lib/voice";

type Context = { params: Promise<{ id: string }> };

/**
 * Receives a recording, has it transcribed and returns the transcript for
 * review. The audio is held in memory for the length of this request only.
 */
export const POST = handle(async (request: Request, { params }: Context) => {
  const { id } = await params;
  let form: FormData;
  try {
    form = await request.formData();
  } catch {
    throw badRequest("Send the recording as a file upload.");
  }
  const file = form.get("audio");
  if (!(file instanceof File)) throw badRequest("No recording was attached.");
  const transcript = await transcribeAudio(id, {
    bytes: Buffer.from(await file.arrayBuffer()),
    mimeType: file.type,
  });
  return Response.json({ transcript });
});
