import { AppError } from "../errors";
import { cloudTranscriptionAllowed } from "../features";
import type { TranscriptToken } from "../types";
import {
  readableText,
  type TranscriptionInput,
  type TranscriptionProvider,
  type TranscriptionResult,
} from "./provider";

/**
 * Speech to text with ElevenLabs Scribe, called from the server. Only used
 * when cloud transcription is turned on. Asks ElevenLabs to delete each
 * transcript afterwards.
 */

const API = "https://api.elevenlabs.io/v1/speech-to-text";
const DEFAULT_MODEL = "scribe_v3";

const EXTENSIONS: Record<string, string> = {
  "audio/webm": "webm",
  "audio/mp4": "m4a",
  "audio/ogg": "ogg",
  "audio/mpeg": "mp3",
  "audio/wav": "wav",
};

interface ScribeWord {
  text?: unknown;
  start?: unknown;
  end?: unknown;
  type?: unknown;
}

/**
 * ElevenLabs Scribe speech to text, called from the server. The key is read
 * from the environment and never reaches the browser.
 *
 * After a successful transcription this asks ElevenLabs to delete its stored
 * transcript. That is a deletion request for the transcript only. It is not
 * zero retention: ElevenLabs may keep request data for a period under its
 * privacy policy.
 */
export class ElevenLabsProvider implements TranscriptionProvider {
  readonly name = "elevenlabs";
  readonly model = process.env.ELEVENLABS_STT_MODEL || DEFAULT_MODEL;

  async transcribe(input: TranscriptionInput): Promise<TranscriptionResult> {
    // A second lock behind the provider choice: nothing is sent unless the
    // installation has turned cloud transcription on.
    if (!cloudTranscriptionAllowed()) {
      throw new AppError(
        403,
        "CLOUD_TRANSCRIPTION_OFF",
        "Cloud transcription is turned off in this version. Voice notes are transcribed on this Mac.",
      );
    }
    const apiKey = process.env.ELEVENLABS_API_KEY;
    if (!apiKey) {
      throw new AppError(
        500,
        "TRANSCRIPTION_NOT_CONFIGURED",
        "No transcription key is configured. Add ELEVENLABS_API_KEY to .env.local and restart.",
      );
    }

    const form = new FormData();
    form.append("model_id", this.model);
    form.append("tag_audio_events", "true");
    form.append("timestamps_granularity", "word");
    for (const term of input.keyterms) form.append("keyterms", term);
    const extension = EXTENSIONS[input.mimeType] ?? "webm";
    form.append(
      "file",
      new Blob([new Uint8Array(input.bytes)], { type: input.mimeType }),
      `voice-note.${extension}`,
    );

    let response: Response;
    try {
      response = await fetch(API, {
        method: "POST",
        headers: { "xi-api-key": apiKey },
        body: form,
        signal: AbortSignal.timeout(120_000),
      });
    } catch {
      throw new AppError(
        503,
        "TRANSCRIPTION_UNREACHABLE",
        "Could not reach the transcription service. Check your connection and try again.",
      );
    }

    if (response.status === 401 || response.status === 403) {
      throw new AppError(502, "TRANSCRIPTION_AUTH", "The transcription service rejected the API key. Check ELEVENLABS_API_KEY.");
    }
    if (response.status === 429) {
      throw new AppError(503, "TRANSCRIPTION_BUSY", "The transcription service is busy or the account is out of quota. Try again shortly.");
    }
    if (!response.ok) {
      throw new AppError(502, "TRANSCRIPTION_FAILED", `The transcription service returned an error (${response.status}). Try again.`);
    }

    let body: Record<string, unknown>;
    try {
      body = (await response.json()) as Record<string, unknown>;
    } catch {
      throw new AppError(502, "TRANSCRIPTION_FAILED", "The transcription service returned something unreadable. Try again.");
    }

    const words = Array.isArray(body.words) ? (body.words as ScribeWord[]) : [];
    const number = (value: unknown) => (typeof value === "number" && Number.isFinite(value) ? value : null);
    const all = words
      .filter((word) => typeof word.text === "string")
      .map((word) => ({
        text: word.text as string,
        start: number(word.start),
        end: number(word.end),
        type: typeof word.type === "string" ? word.type : "word",
      }));

    const text = all.length > 0 ? readableText(all) : typeof body.text === "string" ? body.text.trim() : "";
    const tokens: TranscriptToken[] = all
      .filter((token) => token.type === "word" || token.type === "audio_event")
      .map((token) => ({ ...token, text: token.text.trim(), type: token.type as TranscriptToken["type"] }))
      .filter((token) => token.text);

    const transcriptId = typeof body.transcription_id === "string" ? body.transcription_id : null;
    const remoteTranscriptDeleted = transcriptId ? await this.deleteTranscript(apiKey, transcriptId) : false;

    return {
      text,
      tokens,
      language: typeof body.language_code === "string" ? body.language_code : null,
      durationSeconds: number(body.audio_duration_secs),
      remoteTranscriptDeleted,
    };
  }

  private async deleteTranscript(apiKey: string, transcriptId: string): Promise<boolean> {
    try {
      const response = await fetch(`${API}/transcripts/${encodeURIComponent(transcriptId)}`, {
        method: "DELETE",
        headers: { "xi-api-key": apiKey },
        signal: AbortSignal.timeout(30_000),
      });
      return response.ok;
    } catch {
      return false;
    }
  }
}
