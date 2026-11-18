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

  it("writes four blind versions that differ only in how the first wedding's lessons reach the writing", async () => {
    const outDir = dataDir();
    const seen: AIRequest[] = [];
    const usage: number[] = [];
    const provider: AIProvider = {
      name: "mock",
      complete: async (r) => {
        seen.push(r);
        r.onUsage?.({ provider: "mock", model: "m", inputTokens: 1000, outputTokens: 100, seconds: 1 });
        usage.push(1);
        return mock.complete({ ...r, onUsage: undefined });
      },
    };
    const folder = await runTransfer({ provider, outDir });

    const files = (await readdir(folder)).sort();
    expect(files).toEqual(["data", "key", "review.md", "version-1.md", "version-2.md", "version-3.md", "version-4.md"]);
    const key = JSON.parse(await readFile(path.join(folder, "key", "key.json"), "utf8"));
    expect([1, 2, 3, 4].map((v) => key[`version-${v}`]).sort()).toEqual(["control", "edit", "prompt", "soft"]);
    expect(key.wedding).toEqual({ number: 1, name: "Lena and Marcus (fictional)" });
    expect(Object.keys(key.checks).sort()).toEqual(["control", "edit", "prompt", "soft"]);
    // Each arm writes three drafts; the edit arm adds three edit calls. $2 + $10 per million tokens.
    expect(key.cost.control).toEqual({ calls: 3, inputTokens: 3000, outputTokens: 300, seconds: 3, dollars: 0.009 });
    expect(key.cost.edit.calls).toBe(6);
    expect(key.editor.perDraft.narrative).toMatchObject({ failed: false });

    const [, learner, control] = await listCreators();
    const learned = await getLearning(learner.id);
    // Five lessons were remembered; the draft-only one stayed on wedding A.
    expect(learned.preferences).toHaveLength(5);
    expect(JSON.stringify(learned.preferences)).not.toContain("umbrellas");
    expect((await getLearning(control.id)).preferences).toEqual([]);

    // The target wedding: 12 drafts (4 arms × 3) and 3 edit passes.
    const target = seen.filter((r) => r.user.includes("Lena and Marcus"));
    const drafts = target.filter((r) => !r.revise);
    const edits = target.filter((r) => r.revise);
    expect(drafts).toHaveLength(12);
    expect(edits).toHaveLength(3);
    const lesson = "We never open with the weather.";
    // Rules (3 drafts) and tendencies (3 drafts) carry the lessons; control and the edit arm's writer do not.
    expect(drafts.filter((r) => r.user.includes(lesson))).toHaveLength(6);
    expect(drafts.filter((r) => r.user.includes("CREATOR TENDENCIES"))).toHaveLength(3);
    expect(edits.every((r) => r.user.includes(lesson) && r.effort === "low")).toBe(true);
    expect(target.some((r) => r.user.includes("Rosa") || r.user.includes("umbrellas"))).toBe(false);
    expect(key.checks.edit.fromWeddingA).toEqual([]);
  });

  it("takes the target weddings in turn, or the one named in WEDDING", async () => {
    const outDir = dataDir();
    const provider: AIProvider = { name: "mock", complete: (r) => mock.complete(r) };
    const first = await runTransfer({ provider, outDir });
    const second = await runTransfer({ provider, outDir });
    const wedding = async (f: string) => JSON.parse(await readFile(path.join(f, "key", "key.json"), "utf8")).wedding.number;
    expect([await wedding(first), await wedding(second)]).toEqual([1, 2]);
    process.env.WEDDING = "3";
    try {
      expect(await wedding(await runTransfer({ provider, outDir }))).toBe(3);
    } finally {
      delete process.env.WEDDING;
    }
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
    expect(key.unreadableReplies).toEqual([{ step: "control-carousel", file: path.join("failed-replies", "control-carousel-1.txt") }]);
    expect(await readFile(path.join(folder, "failed-replies", "control-carousel-1.txt"), "utf8")).toContain("plain coloured squares");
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
