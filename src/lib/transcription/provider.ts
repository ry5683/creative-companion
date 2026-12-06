import type { TranscriptToken } from "../types";
import { cloudTranscriptionAllowed } from "../features";
import { whisperMissing } from "./whisper";
import { AppError } from "../errors";
import { isHosted } from "../storage";
import { metered as meter } from "../usage";

/**
 * Picks who turns a voice note into text: Whisper on this computer, ElevenLabs
 * in the cloud (only when allowed), or a placeholder. The rest of the app only
 * sees the TranscriptionProvider interface below.
 */

export interface TranscriptionInput {
  bytes: Buffer;
  mimeType: string;
  /** Names and terms the speaker is likely to say, to help spelling. */
  keyterms: string[];
}

export interface TranscriptionResult {
  /** Readable text with non-speech sounds removed. */
  text: string;
  tokens: TranscriptToken[];
  language: string | null;
  durationSeconds: number | null;
  /**
   * Whether the provider confirmed deleting its stored copy of the
   * transcript. null means the provider keeps nothing to delete (mock).
   */
  remoteTranscriptDeleted: boolean | null;
}

/** The only surface the rest of the app sees. Swap providers behind it. */
export interface TranscriptionProvider {
  readonly name: string;
  readonly model: string;
  transcribe(input: TranscriptionInput): Promise<TranscriptionResult>;
}

export type TranscriptionName = "whisper" | "elevenlabs" | "mock";

/**
 * Where the creator wants transcription to happen:
 * - "auto": on this Mac when Whisper is installed, otherwise the cloud
 * - "local": on this Mac only
 * - "cloud": ElevenLabs only
 */
export type TranscriptionSetting = "auto" | "local" | "cloud";

export function whisperReady(): boolean {
  return whisperMissing() === null;
}

/** Cloud transcription needs both a key and CC_CLOUD_TRANSCRIPTION=on. */
export function cloudReady(): boolean {
  return cloudTranscriptionAllowed() && Boolean(process.env.ELEVENLABS_API_KEY);
}

/**
 * Which transcriber a recording would go to. TRANSCRIPTION_PROVIDER in the
 * environment overrides the setting (tests and troubleshooting).
 */
export function transcriptionProviderName(setting: TranscriptionSetting = "auto"): TranscriptionName {
  // Hosted servers have no Whisper: recordings go to ElevenLabs or nowhere.
  if (isHosted()) return cloudReady() ? "elevenlabs" : "mock";
  const forced = process.env.TRANSCRIPTION_PROVIDER?.toLowerCase();
  if (forced === "elevenlabs") return cloudTranscriptionAllowed() ? "elevenlabs" : "mock";
  if (forced === "mock" || forced === "whisper") return forced;
  if (setting === "local") return "whisper";
  if (setting === "cloud") return cloudReady() ? "elevenlabs" : "mock";
  if (whisperReady()) return "whisper";
  return cloudReady() ? "elevenlabs" : "mock";
}

export async function getTranscriptionProvider(setting: TranscriptionSetting = "auto"): Promise<TranscriptionProvider> {
  const name = transcriptionProviderName(setting);
  if (name === "whisper") {
    const { WhisperProvider } = await import("./whisper");
    return new WhisperProvider();
  }
  if (name === "elevenlabs") {
    const { ElevenLabsProvider } = await import("./elevenlabs");
    return metered(new ElevenLabsProvider());
  }
  // Placeholder transcripts are for trying the app offline, never for hosted users.
  if (isHosted()) {
    console.error("Hosted with no transcription: set CC_CLOUD_TRANSCRIPTION=on and ELEVENLABS_API_KEY.");
    throw new AppError(503, "TRANSCRIPTION_UNAVAILABLE", "Voice notes cannot be transcribed right now. Type the note instead, or try again later.");
  }
  const { MockTranscriptionProvider } = await import("./mock");
  return new MockTranscriptionProvider();
}

/** Every cloud transcription is started in the usage ledger first (hosted only; see ../usage). */
function metered(inner: TranscriptionProvider): TranscriptionProvider {
  return {
    name: inner.name,
    model: inner.model,
    transcribe: (input) => meter("transcribe", () => inner.transcribe(input)),
  };
}

/** Rebuilds readable text from tokens, leaving out sounds such as laughter. */
export function readableText(tokens: { text: string; type: string }[]): string {
  return tokens
    .filter((token) => token.type !== "audio_event")
    .map((token) => token.text)
    .join("")
    .replace(/[ \t]{2,}/g, " ")
    .replace(/ +([,.!?;:])/g, "$1")
    .trim();
}
