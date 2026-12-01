import { handle, readJson } from "@/lib/http";
import { speechText, synthesize } from "@/lib/speech";

/** A short spoken reply from the companion, as MP3. Signed in only (handle checks). */
export const POST = handle(async (request: Request) => {
  const text = speechText((await readJson(request)).text);
  const audio = await synthesize(text);
  return new Response(audio, {
    headers: { "Content-Type": "audio/mpeg", "Cache-Control": "private, max-age=86400" },
  });
});
