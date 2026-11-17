import { describe, expect, it } from "vitest";
import { SAMPLES, WEDDING_A, WEDDING_B } from "../experiments/learning-transfer/fixtures";
import { VOCABULARY } from "../experiments/transcription-compare/clips";
import { applySuggestion, findNearMisses, soundKey } from "@/lib/nearMiss";
import type { TranscriptionProvider } from "@/lib/transcription/provider";
import { applyPatch } from "@/lib/service";
import { createProject } from "@/lib/store";
import { transcribeAudio } from "@/lib/voice";
import { useTempDataDir } from "./helpers";

const pairs = (text: string, names = VOCABULARY) => findNearMisses(text, names).map((m) => [m.heard, m.suggestion]);

describe("near-miss names", () => {
  it("catches the mishearings from the step 9 comparison", () => {
    // Whisper's two real misses.
    expect(pairs("Ximena asked for the Sanjit photos first.")).toEqual([["Sanjit", "sangeet"]]);
    expect(pairs("Joaquin forgot the steps and Marisol just kept reading.")).toEqual([["Marisol", "Maricel"]]);
    // Others from the same run.
    expect(pairs("When the barat of Juhi and Amon arrived")).toEqual([
      ["barat", "baraat"],
      ["Amon", "Aman"],
    ]);
    expect(pairs("Sihobhan and Oluasian had the ceremony")).toEqual([
      ["Sihobhan", "Siobhan"],
      ["Oluasian", "Oluwaseun"],
    ]);
    expect(pairs("We culled the whole gallery after shoot")).toEqual([["after shoot", "Aftershoot"]]);
  });

  it("leaves correct names, accents and possessives alone", () => {
    expect(pairs("Juhi and Aman, Joaquin and Maricel's Lola, at the Larkspur Boathouse.")).toEqual([]);
    expect(pairs("Marisol's veil")).toEqual([["Marisol", "Maricel"]]);
  });

  it("flags nothing in ordinary wedding writing", () => {
    const prose = [...SAMPLES.map((s) => s.text), ...WEDDING_A.notes, ...WEDDING_B.notes, ...WEDDING_A.photos, ...WEDDING_B.photos].join("\n");
    expect(findNearMisses(prose, VOCABULARY)).toEqual([]);
    expect(pairs("A man came along at noon, and the band played more songs.")).toEqual([]);
  });

  it("only uses the names it is given", () => {
    expect(findNearMisses("Marisol danced", [])).toEqual([]);
    expect(pairs("Marisol danced", ["Ana", "Theo"])).toEqual([]);
  });

  it("swaps in the suggestion without touching the rest", () => {
    const text = "During the first dance, Marisol just kept leading.";
    const [miss] = findNearMisses(text, ["Maricel"]);
    expect(applySuggestion(text, miss)).toBe("During the first dance, Maricel just kept leading.");
    expect(soundKey("Sanjit")).toBe(soundKey("sangeet"));
  });
});

describe("transcripts come back with the project's names", () => {
  useTempDataDir();

  it("returns the names used as vocabulary, for checking in review", async () => {
    const project = await createProject("Maricel and Joaquín");
    await applyPatch(project.id, { details: [{ label: "Couple", value: "Maricel and Joaquín" }] });
    const provider: TranscriptionProvider = {
      name: "scripted",
      model: "m",
      transcribe: async () => ({ text: "Marisol and Joaquin danced.", tokens: [], language: "en", durationSeconds: 2, remoteTranscriptDeleted: null }),
    };
    const result = await transcribeAudio(project.id, { bytes: Buffer.from("a"), mimeType: "audio/webm" }, { provider });
    expect(result.names).toEqual(["Maricel", "Joaquín"]);
    expect(pairs(result.text, result.names)).toEqual([["Marisol", "Maricel"]]);
  });
});
