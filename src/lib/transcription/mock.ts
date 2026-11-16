import type { TranscriptionProvider, TranscriptionResult } from "./provider";

/**
 * A stand-in that needs no key and sends audio nowhere. It returns a fixed
 * transcript so recording and review can be tried and tested offline.
 */
export class MockTranscriptionProvider implements TranscriptionProvider {
  readonly name = "mock";
  readonly model = "placeholder";

  async transcribe(): Promise<TranscriptionResult> {
    const words = "This is a placeholder transcript. Add a transcription key to hear your own words here.".split(" ");
    let clock = 0;
    const tokens = words.map((text) => {
      const start = clock;
      clock += 0.4;
      return { text, start, end: clock - 0.05, type: "word" as const };
    });
    return {
      text: words.join(" "),
      tokens,
      language: "eng",
      durationSeconds: clock,
      remoteTranscriptDeleted: null,
    };
  }
}
