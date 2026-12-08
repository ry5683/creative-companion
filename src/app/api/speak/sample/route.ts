import { handle } from "@/lib/http";
import { perPersonLimit } from "@/lib/limits";
import { speechVoice, synthesize } from "@/lib/speech";
import { sampleLine } from "@/lib/voices";

/**
 * A voice's try-out line (Settings > Companion, setup), as MP3:
 * GET /api/speak/sample?voice=fun-pixel. Every voice says the same fixed line
 * for everyone (lib/voices.ts sampleLine), so the answer can be kept: the
 * browser and Vercel's cache hold it, ElevenLabs makes each one about once
 * per deploy, and a tap on a voice plays it straight away. Only voices on the
 * list; anything else gets the usual voice.
 */
const checkLimit = perPersonLimit(200, 60 * 60 * 1000, "That's a lot of voices for one hour. Try again in a little while.");

export const GET = handle(async (request: Request) => {
  const voice = speechVoice(new URL(request.url).searchParams.get("voice"));
  checkLimit();
  const audio = await synthesize(sampleLine(voice), voice);
  return new Response(audio, {
    headers: {
      "Content-Type": "audio/mpeg",
      // A new deploy clears Vercel's cache, so a voice swapped in settings is heard after the next deploy.
      "Cache-Control": "public, max-age=604800, s-maxage=31536000, stale-while-revalidate=86400",
    },
  });
});
