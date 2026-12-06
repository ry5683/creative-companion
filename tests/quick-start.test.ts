import { describe, expect, it } from "vitest";
import { MockProvider } from "@/lib/ai/mock";
import type { AIProvider, AIRequest } from "@/lib/ai/provider";
import { getBrandVoice } from "@/lib/brandVoice";
import { getLearning } from "@/lib/learning";
import {
  addSamples,
  answerQuestion,
  correctSample,
  finishQuickStart,
  getQuickStart,
  openQuickStart,
  questionsFor,
  shouldOffer,
  skipQuickStart,
  writeSample,
} from "@/lib/quickStart";
import { useTempDataDir } from "./helpers";

const mock = new MockProvider();

function counting(seen: AIRequest[]): AIProvider {
  return {
    name: "counting",
    complete(request) {
      seen.push(request);
      return mock.complete(request);
    },
  };
}

const A = "rain all morning so we stayed in the kitchen. her dad made eggs nobody ate. then the sun came out for eleven minutes.";
const B = "small wedding, long table, one toast that went on too long and nobody minded. the best photos were after the cake 🎂";
const C = "You two were the calmest couple I've photographed all year, and the barn has never looked better than it did for you.";

describe("which taps to ask", () => {
  it("asks only where the samples disagree", () => {
    expect(questionsFor([A, B])).toEqual(["emoji"]);
    expect(questionsFor([A, C])).toEqual(["address"]);
    expect(questionsFor([A, A])).toEqual([]);
  });
});

describe("the first five minutes", () => {
  useTempDataDir();

  it("goes from samples to a caption in at most three AI calls, then learns from a fix", async () => {
    expect(await shouldOffer("studio")).toBe(true);
    await openQuickStart("studio");
    await expect(addSamples("studio", [A, "too short"])).rejects.toThrow(/at least two/);

    const seen: AIRequest[] = [];
    const ai = counting(seen);
    const { questions } = await addSamples("studio", [A, B, C], { provider: ai });
    expect(questions).toEqual(["emoji", "address"]);
    await answerQuestion("studio", "emoji", "never");
    await answerQuestion("studio", "address", "couple");
    const first = await writeSample("studio", { provider: ai });
    // Profile, sample, and the meaning check run for the second answer (the mock stands in for the small model there).
    expect(seen.filter((r) => r.kind !== "match").map((r) => r.kind)).toEqual(["voice", "sample"]);
    expect(seen.find((r) => r.kind === "sample")?.user).toContain("- Never use emojis");
    expect(first.caption).toContain("Placeholder caption");
    expect(first.generic).toMatch(/magical/);

    const fixed = await correctSample("studio", "Shorter, and never say magical", { provider: ai });
    expect(fixed.habit).toMatchObject({ text: "Shorter, and never say magical", origin: "explicit" });
    expect(seen.at(-1)?.user).toContain("- Shorter, and never say magical");

    expect((await getBrandVoice("studio")).approved).toBe(false);
    await expect(finishQuickStart("studio", 9)).rejects.toThrow(/1 to 5/);
    const state = await finishQuickStart("studio", 4);
    expect((await getBrandVoice("studio")).approved).toBe(true);
    expect(state).toMatchObject({ rating: 4, corrections: 1 });
    for (const step of ["openedAt", "samplesAt", "firstSampleAt", "finishedAt"] as const) expect(state[step]).toBeTruthy();
    // Only times and the rating are kept, never the writing.
    expect(JSON.stringify(await getQuickStart("studio"))).not.toContain("kitchen");
    expect(await shouldOffer("studio")).toBe(false);
    expect((await getLearning("studio")).preferences).toHaveLength(3);
  });

  it("skipping changes nothing but stops the offer", async () => {
    await skipQuickStart("studio");
    expect(await shouldOffer("studio")).toBe(false);
    expect((await getBrandVoice("studio")).samples).toEqual([]);
    expect(await answerQuestion("studio", "emoji", "")).toBeNull();
  });
});
