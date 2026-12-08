import { badRequest } from "./errors";
import { getSettings } from "./settings";
import { isHosted } from "./storage";
import { getProject, listProjects } from "./store";
import {
  getTranscriptionProvider,
  type TranscriptionProvider,
} from "./transcription/provider";
import type { NoteTranscription, Project } from "./types";

/**
 * Turns a recording into a transcript for the photographer to review.
 *
 * The audio exists only in memory here: it is never written to disk by this
 * application, and nothing is saved to the project until the photographer
 * confirms the transcript in the browser.
 */

export const MAX_AUDIO_BYTES = 15 * 1024 * 1024;
/** Hosted requests are capped at about 4.5 MB by the host, so hosted recordings must be smaller. */
export const MAX_HOSTED_AUDIO_BYTES = 4 * 1024 * 1024;

export const maxAudioBytes = () => (isHosted() ? MAX_HOSTED_AUDIO_BYTES : MAX_AUDIO_BYTES);
export const audioTooLarge = () =>
  isHosted()
    ? "The recording is too large. Keep voice notes to about three minutes, or record two shorter ones."
    : "The recording is too large. Keep voice notes under five minutes.";

const AUDIO_TYPES = new Set(["audio/webm", "audio/mp4", "audio/ogg", "audio/mpeg", "audio/wav"]);

/** "audio/webm;codecs=opus" -> "audio/webm" */
export function baseMimeType(mimeType: string): string {
  return mimeType.split(";")[0].trim().toLowerCase();
}

/** Names from the confirmed details, to help the transcriber spell them. */
export function buildKeyterms(project: Project): string[] {
  const terms = new Set<string>();
  for (const detail of project.details) {
    for (const piece of detail.value.split(/[,&/;]|\band\b/i)) {
      const term = piece.trim();
      const wordCount = term.split(/\s+/).length;
      if (term.length >= 2 && term.length <= 50 && wordCount <= 5 && /[A-Za-zÀ-ÿ]/.test(term)) {
        terms.add(term);
      }
    }
  }
  return [...terms].slice(0, 50);
}

export interface TranscriptForReview {
  text: string;
  transcription: NoteTranscription;
  /** See TranscriptionResult.remoteTranscriptDeleted. */
  remoteTranscriptDeleted: boolean | null;
  /** This project's names, for checking the transcript for near misses. */
  names: string[];
}

export async function transcribeAudio(
  /** null for a command said outside a shoot (the home page): shoot names help it hear them. */
  projectId: string | null,
  file: { bytes: Buffer; mimeType: string },
  options: { provider?: TranscriptionProvider } = {},
): Promise<TranscriptForReview> {
  const project = projectId ? await getProject(projectId) : null;
  const mimeType = baseMimeType(file.mimeType);
  if (!AUDIO_TYPES.has(mimeType)) throw badRequest("That recording format is not supported.");
  if (file.bytes.length === 0) throw badRequest("The recording is empty. Try recording again.", "EMPTY_RECORDING");
  if (file.bytes.length > maxAudioBytes()) throw badRequest(audioTooLarge());

  const provider = options.provider ?? (await getTranscriptionProvider((await getSettings()).transcription));
  const keyterms = project
    ? buildKeyterms(project)
    : (await listProjects()).filter((p) => !p.sample).flatMap((p) => p.name.split(/[,&]|\band\b/i).map((w) => w.trim())).filter(Boolean).slice(0, 50);
  const result = await provider.transcribe({
    bytes: file.bytes,
    mimeType,
    keyterms,
  });

  if (!result.text.trim()) {
    throw badRequest("No speech was found in the recording. Check your microphone and try again.", "NO_SPEECH");
  }

  return {
    text: result.text.trim(),
    transcription: {
      provider: provider.name,
      model: provider.model,
      durationSeconds: result.durationSeconds,
      language: result.language,
      tokens: result.tokens.slice(0, 5000),
      transcribedAt: new Date().toISOString(),
    },
    remoteTranscriptDeleted: result.remoteTranscriptDeleted,
    names: keyterms,
  };
}
