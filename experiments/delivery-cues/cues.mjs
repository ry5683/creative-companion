/**
 * Turns Scribe word timings into plain observations about delivery.
 *
 * An observation says what was detected and where: a sound, or a silence.
 * It never says what the speaker felt. "A laugh was detected" is an
 * observation; "she was delighted" is an interpretation and is not allowed.
 */

export const PAUSE_SECONDS = 1.5;

const clock = (seconds) => `${Math.floor(seconds / 60)}:${String(Math.floor(seconds % 60)).padStart(2, "0")}`;

const quote = (words) => `"${words.map((word) => word.text.trim()).join(" ")}"`;

/** Rebuilds the readable transcript, leaving out detected sounds. */
export function transcriptText(words) {
  return words
    .filter((word) => word.type !== "audio_event")
    .map((word) => word.text)
    .join("")
    .replace(/[ \t]{2,}/g, " ")
    .replace(/ +([,.!?;:])/g, "$1")
    .trim();
}

/**
 * @param {{text: string, start?: number|null, end?: number|null, type?: string}[]} words
 * @returns {{at: number, kind: "sound"|"pause", text: string}[]}
 */
export function deriveCues(words, pauseSeconds = PAUSE_SECONDS) {
  const spoken = words.filter((word) => word.type === "word" && typeof word.start === "number");
  const cues = [];

  for (const event of words.filter((word) => word.type === "audio_event" && typeof word.start === "number")) {
    const before = spoken.filter((word) => word.start < event.start).slice(-5);
    const label = event.text.replace(/[()[\]]/g, "").trim().toLowerCase();
    cues.push({
      at: event.start,
      kind: "sound",
      text: `Sound detected at ${clock(event.start)}: ${label}${before.length ? `, after the words ${quote(before)}` : ""}.`,
    });
  }

  for (let index = 1; index < spoken.length; index++) {
    const previous = spoken[index - 1];
    const gap = spoken[index].start - (previous.end ?? previous.start);
    // A silence filled by a detected sound is already reported above.
    const filled = words.some(
      (word) => word.type === "audio_event" && word.start >= (previous.end ?? previous.start) && word.start < spoken[index].start,
    );
    if (gap >= pauseSeconds && !filled) {
      cues.push({
        at: previous.end ?? previous.start,
        kind: "pause",
        text: `Silence of ${gap.toFixed(1)} seconds at ${clock(previous.end ?? previous.start)}, before the words ${quote(spoken.slice(index, index + 5))}.`,
      });
    }
  }

  return cues.sort((a, b) => a.at - b.at);
}
