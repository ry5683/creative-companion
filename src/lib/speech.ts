import { AppError, badRequest } from "./errors";
import { cloudTranscriptionAllowed } from "./features";

/**
 * The companion's spoken replies ("Done, your reel's ready"), as audio from
 * ElevenLabs text to speech. Server only: the key never reaches the browser.
 * Only the short reply is sent, never shoot notes, drafts or photos.
 * Where ElevenLabs isn't set up (the local version), the browser speaks the
 * reply with its own built-in voice instead, and nothing leaves the computer.
 */

const API = "https://api.elevenlabs.io/v1/text-to-speech";
/** A warm, natural ElevenLabs stock voice; ELEVENLABS_VOICE_ID picks another. */
const DEFAULT_VOICE = "21m00Tcm4TlvDq8ikWAM";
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

export async function synthesize(text: string, fetcher: typeof fetch = fetch): Promise<ArrayBuffer> {
  if (!speechAvailable()) throw new AppError(404, "SPEECH_UNAVAILABLE", "Spoken replies aren't set up here.");
  const voice = process.env.ELEVENLABS_VOICE_ID || DEFAULT_VOICE;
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
    console.error(`[speech] ElevenLabs refused: ${response.status}`);
    throw new AppError(503, "SPEECH_FAILED", "The spoken reply didn't work.");
  }
  return response.arrayBuffer();
}
