import type { TranscriptToken } from "../types";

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

export function transcriptionProviderName(): "elevenlabs" | "mock" {
  const chosen = process.env.TRANSCRIPTION_PROVIDER?.toLowerCase();
  if (chosen === "mock") return "mock";
  if (chosen === "elevenlabs") return "elevenlabs";
  return process.env.ELEVENLABS_API_KEY ? "elevenlabs" : "mock";
}

export async function getTranscriptionProvider(): Promise<TranscriptionProvider> {
  if (transcriptionProviderName() === "elevenlabs") {
    const { ElevenLabsProvider } = await import("./elevenlabs");
    return new ElevenLabsProvider();
  }
  const { MockTranscriptionProvider } = await import("./mock");
  return new MockTranscriptionProvider();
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
