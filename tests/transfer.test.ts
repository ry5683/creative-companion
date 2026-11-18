import { readFile, readdir } from "node:fs/promises";
import path from "node:path";
import { describe, expect, it } from "vitest";
import type { AIProvider, AIRequest } from "@/lib/ai/provider";
import { MockProvider } from "@/lib/ai/mock";
import { getLearning } from "@/lib/learning";
import { listCreators } from "@/lib/creators";
import { dataDir } from "@/lib/store";
import { WEATHER_PATTERNS } from "../experiments/learning-transfer/fixtures";
import { firstSentence, placeholderPng, runTransfer } from "../experiments/learning-transfer/transfer";
import { useTempDataDir } from "./helpers";

const mock = new MockProvider();

describe("learning transfer experiment", () => {
  useTempDataDir();

  it("makes valid placeholder PNGs", () => {
    const png = placeholderPng([10, 20, 30]);
    expect(png.subarray(1, 4).toString("ascii")).toBe("PNG");
  });

  it("differs between the two arms only by what was learned on the first wedding", async () => {
    const outDir = dataDir();
    const seen: AIRequest[] = [];
    const provider: AIProvider = { name: "mock", complete: async (r) => (seen.push(r), mock.complete(r)) };
    const folder = await runTransfer({ provider, outDir });

    const files = (await readdir(folder)).sort();
    expect(files).toEqual(["data", "key", "review.md", "version-1.md", "version-2.md"]);
    const key = JSON.parse(await readFile(path.join(folder, "key", "key.json"), "utf8"));
    expect([key["version-1"], key["version-2"]].sort()).toEqual(["control", "learned"]);

    const [, learner, control] = await listCreators();
    const learned = await getLearning(learner.id);
    // Three lessons were remembered; the draft-only one stayed on wedding A.
    expect(learned.preferences.map((p) => p.appliesTo)).toEqual(["all", "all", "carousel"]);
    expect(JSON.stringify(learned.preferences)).not.toContain("umbrellas");
    expect((await getLearning(control.id)).preferences).toEqual([]);

    // Wedding B's prompts: the learner's carry the lessons, the control's do not.
    const bPrompts = seen.filter((r) => r.user.includes("Lena and Marcus"));
    const withLessons = bPrompts.filter((r) => r.user.includes("We never open with the weather."));
    expect(withLessons).toHaveLength(3);
    expect(bPrompts).toHaveLength(6);
    expect(bPrompts.some((r) => r.user.includes("Rosa") || r.user.includes("umbrellas"))).toBe(false);
    expect(key.checks.learned.fromWeddingA).toEqual([]);
  });
});

describe("learning transfer experiment, unreadable replies", () => {
  useTempDataDir();

  it("saves an unreadable reply, retries once, and records it in the key", async () => {
    let carouselCalls = 0;
    const provider: AIProvider = {
      name: "flaky",
      complete: async (r) => {
        if (r.kind === "carousel" && r.user.includes("Lena and Marcus") && carouselCalls++ === 0) {
          return "These photos look like plain coloured squares, so I can't choose slides.";
        }
        return mock.complete(r);
      },
    };
    const folder = await runTransfer({ provider, outDir: dataDir() });
    const key = JSON.parse(await readFile(path.join(folder, "key", "key.json"), "utf8"));
    expect(key.unreadableReplies).toEqual([{ step: "learned-carousel", file: path.join("failed-replies", "learned-carousel-1.txt") }]);
    expect(await readFile(path.join(folder, "failed-replies", "learned-carousel-1.txt"), "utf8")).toContain("plain coloured squares");
  });

  it("stops after two unreadable replies for the same step and says where they are", async () => {
    const provider: AIProvider = {
      name: "broken",
      complete: async (r) => (r.kind === "carousel" ? "Sorry, no JSON today." : mock.complete(r)),
    };
    await expect(runTransfer({ provider, outDir: dataDir() })).rejects.toThrow(/could not be read twice.*failed-replies/);
  });
});

describe("learning transfer checks", () => {
  const opens = (text: string) => WEATHER_PATTERNS.some((p) => p.test(firstSentence(text)));

  it("counts an opening about the weather, from Ryan's first real run", () => {
    expect(opens("The morning was cold and bright, and the hair got done.")).toBe(true);
    expect(opens("It was a cold, bright morning.")).toBe(true);
    expect(opens("It rained all morning and stopped ten minutes before the ceremony.")).toBe(true);
  });

  it("does not count a sunny window or a wedding date", () => {
    expect(opens("Lena's twin sisters did her hair in a sunny window. They argued.")).toBe(false);
    expect(opens("Lena and Marcus were married at Cedar Hall on an October Sunday.")).toBe(false);
  });
});
