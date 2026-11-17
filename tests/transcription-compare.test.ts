import { readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { CLIPS, VOCABULARY } from "../experiments/transcription-compare/clips";
import { runComparison, scoreTerms, squash, wordErrorRate, type Engine } from "../experiments/transcription-compare/compare";
import { dataDir } from "@/lib/store";
import { useTempDataDir } from "./helpers";

describe("transcription comparison scoring", () => {
  it("matches names regardless of accents, case, spaces and hyphens, but not other spellings", () => {
    expect(squash("Joaquín")).toBe("joaquin");
    expect(scoreTerms(["Joaquín", "Pic-Time", "Larkspur Boathouse", "Juhi"], "joaquin used pic time at the larkspur boat house with Juhee")).toEqual({
      right: ["Joaquín", "Pic-Time", "Larkspur Boathouse"],
      wrong: ["Juhi"],
    });
  });

  it("computes word error rate against the script", () => {
    expect(wordErrorRate("Juhi and Aman got married", "Juhi and Aman got married.")).toBe(0);
    expect(wordErrorRate("Juhi and Aman got married", "Julie and Amon got married")).toBe(0.4);
    expect(wordErrorRate("a b c d", "a c d")).toBe(0.25);
  });

  it("has ten clips whose terms appear in their own scripts", () => {
    expect(CLIPS).toHaveLength(10);
    for (const clip of CLIPS.filter((c) => c.style !== "natural")) {
      expect(scoreTerms(clip.terms, clip.script).wrong).toEqual([]);
    }
    expect(new Set(VOCABULARY).size).toBe(VOCABULARY.length);
  });
});

describe("transcription comparison run", () => {
  useTempDataDir();

  it("scores each installed engine, skips missing ones, and writes a report", async () => {
    const folder = dataDir();
    await writeFile(path.join(folder, "clip-01.m4a"), "fake");
    await writeFile(path.join(folder, "clip-09.wav"), "fake");
    const perfect: Engine = {
      name: "Perfect",
      local: true,
      unavailable: () => null,
      transcribe: async (_wav, original) => CLIPS.find((c) => original.includes(c.id))!.script,
    };
    const deaf: Engine = { name: "Deaf", local: true, unavailable: () => null, transcribe: async () => "the wedding was nice" };
    const absent: Engine = { name: "Absent", local: false, unavailable: () => "not installed", transcribe: async () => "" };
    const broken: Engine = { name: "Broken", local: true, unavailable: () => null, transcribe: async () => { throw new Error("model crashed"); } };

    const { folder: out, results, missing } = await runComparison({
      recordings: folder,
      outDir: path.join(folder, "out"),
      engines: [perfect, deaf, absent, broken],
      convert: (source) => source,
    });
    expect(missing).toHaveLength(8);
    const [p, d, a, b] = results;
    expect(p.clips.map((c) => [c.clip, c.wrong, c.wer])).toEqual([
      ["clip-01", [], 0],
      ["clip-09", [], null],
    ]);
    expect(d.clips[0].wrong).toEqual(["Juhi", "Aman", "mandap", "baraat", "dhol"]);
    expect(a.skipped).toBe("not installed");
    expect(b.clips[0].error).toBe("model crashed");

    const report = await readFile(path.join(out, "results.md"), "utf8");
    expect(report).toContain("| Perfect | yes | **9/9** |");
    expect(report).toContain("| Deaf | yes | **0/9** |");
    expect(report).toContain("skipped: not installed");
    expect(report).toContain("FAILED: model crashed");
  });
});

describe("transcription comparison instructions", () => {
  it("shows every clip's script in the README, so what is read matches what is scored", async () => {
    const readme = await readFile(path.resolve("experiments/transcription-compare/README.md"), "utf8");
    for (const clip of CLIPS) expect(readme).toContain(clip.script);
  });
});
