/** Small, testable pieces of the voice recorder that need no browser. */

export const MAX_RECORDING_SECONDS = 300;

/**
 * Light prompts shown beside the recorder. They are suggestions for what to
 * talk about, not questions to answer in order.
 */
export const SPEAKING_CUES = [
  "What you remember most",
  "What the photos don't show",
  "What made this one different",
] as const;

/** Formats, most preferred first. Chrome records WebM; Safari records MP4. */
const CANDIDATE_TYPES = ["audio/webm;codecs=opus", "audio/webm", "audio/mp4", "audio/ogg;codecs=opus"];

/** Picks a recording format this browser supports, or "" for its default. */
export function pickRecordingType(isSupported: (type: string) => boolean): string {
  return CANDIDATE_TYPES.find((type) => isSupported(type)) ?? "";
}

/** A plain-language message for a failed microphone request. */
export function describeMicrophoneError(error: unknown): string {
  const name = (error as { name?: string } | null)?.name ?? "";
  switch (name) {
    case "NotAllowedError":
    case "SecurityError":
      return "Microphone access was blocked. Allow the microphone for this page in your browser's site settings, then try again. You can also type your note instead.";
    case "NotFoundError":
    case "OverconstrainedError":
      return "No microphone was found. Connect one and try again, or type your note instead.";
    case "NotReadableError":
    case "AbortError":
      return "The microphone could not be started. Another app may be using it. Close that app and try again.";
    default:
      return "Recording could not start in this browser. You can type your note instead.";
  }
}

/** 75 -> "1:15" */
export function formatClock(totalSeconds: number): string {
  const seconds = Math.max(0, Math.floor(totalSeconds));
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
}

/** Whole minutes between two ISO timestamps, or null if either is missing. */
export function minutesBetween(start: string | undefined, end: string | undefined): number | null {
  if (!start || !end) return null;
  const elapsed = Date.parse(end) - Date.parse(start);
  return Number.isFinite(elapsed) && elapsed >= 0 ? Math.round(elapsed / 60000) : null;
}
