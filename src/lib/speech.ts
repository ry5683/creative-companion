import { AppError, badRequest } from "./errors";
import { cloudTranscriptionAllowed } from "./features";
import { DEFAULT_VOICE, isVoice, VOICES, type CompanionVoice } from "./voices";

/**
 * The companion's spoken replies ("Done, your reel's ready"), as audio from
 * ElevenLabs text to speech. Server only: the key never reaches the browser.
 * Only the short reply is sent, never shoot notes, drafts or photos.
 * Where ElevenLabs isn't set up (the local version), the browser speaks the
 * reply with its own built-in voice instead, and nothing leaves the computer.
 */

const API = "https://api.elevenlabs.io/v1/text-to-speech";
/** ElevenLabs' fastest model, so replies start almost at once. */
const DEFAULT_MODEL = "eleven_flash_v2_5";
export const MAX_SPEECH_CHARS = 240;

/**
 * A key allowed to speak. A separate key (text to speech only) is best, so the
 * transcription key can stay limited to transcribing.
 */
function speechKey(): string {
  return process.env.ELEVENLABS_TTS_API_KEY || process.env.ELEVENLABS_API_KEY || "";
}

export function speechAvailable(): boolean {
  return cloudTranscriptionAllowed() && !!speechKey();
}

/** Text fit to send: one short reply, no markup. */
export function speechText(input: unknown): string {
  if (typeof input !== "string") throw badRequest("Nothing to say.");
  const text = input.replace(/[“”]/g, '"').replace(/\s+/g, " ").trim();
  if (!text) throw badRequest("Nothing to say.");
  if (text.length > MAX_SPEECH_CHARS) throw badRequest("That's too long to say.");
  return text;
}

/** The voice the person picked (lib/voices.ts), or the usual one for anything else. */
export function speechVoice(input: unknown): CompanionVoice {
  return isVoice(input) ? input : DEFAULT_VOICE;
}

/**
 * The ElevenLabs voice id for a choice. Any one voice can be swapped for
 * another from the Voice Library without a code change:
 * ELEVENLABS_VOICE_HER_BRIGHT=<voice id> swaps "her-bright", and so on.
 * ELEVENLABS_VOICE_ID still swaps the usual voice (the one everyone has
 * until they pick another). Anything that doesn't look like a voice id is
 * ignored.
 */
export function elevenLabsVoice(choice: CompanionVoice): string {
  const own = process.env[`ELEVENLABS_VOICE_${choice.toUpperCase().replace(/-/g, "_")}`];
  if (own && VOICE_ID.test(own)) return own;
  const usual = process.env.ELEVENLABS_VOICE_ID;
  if (choice === DEFAULT_VOICE && usual && VOICE_ID.test(usual)) return usual;
  return VOICES[choice].elevenLabs;
}

/** What an ElevenLabs voice id looks like: letters and digits, about 20 of them. */
const VOICE_ID = /^[A-Za-z0-9]{10,40}$/;

export async function synthesize(text: string, choice: CompanionVoice = DEFAULT_VOICE, fetcher: typeof fetch = fetch): Promise<ArrayBuffer> {
  if (!speechAvailable()) throw new AppError(404, "SPEECH_UNAVAILABLE", "Spoken replies aren't set up here.");
  const voice = elevenLabsVoice(choice);
  const response = await fetcher(`${API}/${encodeURIComponent(voice)}?output_format=mp3_44100_64`, {
    method: "POST",
    headers: {
      "xi-api-key": speechKey(),
      "Content-Type": "application/json",
      Accept: "audio/mpeg",
    },
    body: JSON.stringify({ text, model_id: process.env.ELEVENLABS_TTS_MODEL || DEFAULT_MODEL }),
    signal: AbortSignal.timeout(15_000),
  });
  if (!response.ok) {
    // Say why (a voice that needs a paid plan, a voice id that's gone, a key without Text to Speech) so it can be fixed from the logs.
    const why = await response.text().catch(() => "");
    console.error(`[speech] ElevenLabs refused voice "${choice}" (${voice}): ${response.status} ${why.slice(0, 300)}`);
    throw new AppError(503, "SPEECH_FAILED", "The spoken reply didn't work.");
  }
  return response.arrayBuffer();
}
