import { readFile } from "node:fs/promises";
import { describe, expect, it } from "vitest";
import { deriveCues, transcriptText } from "../experiments/delivery-cues/cues.mjs";

const words = JSON.parse(await readFile("experiments/delivery-cues/sample-words.json", "utf8"));

describe("delivery-cue experiment", () => {
  it("rebuilds the transcript without detected sounds", () => {
    expect(transcriptText(words)).toBe("The rings were still in the car. Nobody noticed until the vows. Then it rained.");
  });

  it("reports sounds and long silences with their position", () => {
    const cues = deriveCues(words);
    expect(cues.map((cue) => cue.kind)).toEqual(["sound", "pause"]);
    expect(cues[0].text).toBe('Sound detected at 0:01: laughs, after the words "were still in the car.".');
    expect(cues[1].text).toBe('Silence of 2.4 seconds at 0:04, before the words "Then it rained.".');
  });

  it("does not report a silence that a detected sound fills", () => {
    const cues = deriveCues(words, 1.0);
    expect(cues.filter((cue) => cue.kind === "pause")).toHaveLength(1);
  });

  it("phrases observations as detections, never as feelings", () => {
    for (const cue of deriveCues(words)) {
      expect(cue.text).toMatch(/^(Sound detected|Silence of)/);
      expect(cue.text).not.toMatch(/happy|sad|emotional|moved|joy|nervous|excited|amused|fond|felt|feeling/i);
    }
  });
});
