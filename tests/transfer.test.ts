import { readFile, readdir } from "node:fs/promises";
import path from "node:path";
import { describe, expect, it } from "vitest";
import type { AIProvider, AIRequest } from "@/lib/ai/provider";
import { MockProvider } from "@/lib/ai/mock";
import { getLearning } from "@/lib/learning";
import { listCreators } from "@/lib/creators";
import { dataDir } from "@/lib/store";
import { placeholderPng, runTransfer } from "../experiments/learning-transfer/transfer";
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
