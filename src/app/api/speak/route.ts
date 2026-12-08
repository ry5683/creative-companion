import { handle, readJson } from "@/lib/http";
import { perPersonLimit } from "@/lib/limits";
import { speechText, speechVoice, synthesize } from "@/lib/speech";

/**
 * Spoken replies are paid per character (ElevenLabs) but are not AI calls,
 * so the usage ledger doesn't count them. Replies are short and come one
 * per command, so 120 an hour is far more than anyone speaks.
 */
const checkLimit = perPersonLimit(120, 60 * 60 * 1000, "The companion has talked a lot this hour. Replies show as text for now.");

/** A short spoken reply from the companion, as MP3. Signed in only (handle checks). */
export const POST = handle(async (request: Request) => {
  const body = await readJson(request);
  const text = speechText(body.text);
  checkLimit();
  // Only a name from the list in lib/voices.ts; anything else gets the usual voice.
  const audio = await synthesize(text, speechVoice(body.voice));
  return new Response(audio, {
    headers: { "Content-Type": "audio/mpeg", "Cache-Control": "private, max-age=86400" },
  });
});
