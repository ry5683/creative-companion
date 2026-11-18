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

  it("writes three blind versions that differ only in how the first wedding's lessons are used", async () => {
    const outDir = dataDir();
    const seen: AIRequest[] = [];
    const provider: AIProvider = { name: "mock", complete: async (r) => (seen.push(r), mock.complete(r)) };
    const folder = await runTransfer({ provider, outDir });

    const files = (await readdir(folder)).sort();
    expect(files).toEqual(["data", "key", "review.md", "version-1.md", "version-2.md", "version-3.md"]);
    const key = JSON.parse(await readFile(path.join(folder, "key", "key.json"), "utf8"));
    expect([key["version-1"], key["version-2"], key["version-3"]].sort()).toEqual(["control", "edited", "rules"]);
    expect(Object.keys(key.checks).sort()).toEqual(["control", "edited", "rules"]);
    expect(Object.keys(key.editChanges)).toEqual(["narrative", "carousel", "blog"]);

    const [, learner, control, editor] = await listCreators();
    const learned = await getLearning(learner.id);
    // Three lessons were remembered; the draft-only one stayed on wedding A.
    expect(learned.preferences.map((p) => p.appliesTo)).toEqual(["all", "all", "carousel"]);
    expect(JSON.stringify(learned.preferences)).not.toContain("umbrellas");
    expect((await getLearning(control.id)).preferences).toEqual([]);
    expect((await getLearning(editor.id)).preferences).toEqual([]);

    // Wedding B: 9 drafts (3 arms × 3) and 3 edit passes.
    const bPrompts = seen.filter((r) => r.user.includes("Lena and Marcus"));
    const drafts = bPrompts.filter((r) => !r.revise);
    const edits = bPrompts.filter((r) => r.revise);
    expect(drafts).toHaveLength(9);
    expect(edits).toHaveLength(3);
    // Only the rules arm's drafts carry the lessons; the editor gets them afterwards.
    expect(drafts.filter((r) => r.user.includes("We never open with the weather."))).toHaveLength(3);
    expect(edits.every((r) => r.user.includes("We never open with the weather.") && r.user.includes("fewest possible changes"))).toBe(true);
    expect(edits.find((r) => r.kind === "carousel")!.user).toMatch(/three sentences at most/i);
    expect(edits.find((r) => r.kind === "narrative")!.user).not.toMatch(/three sentences at most/i);
    expect(bPrompts.some((r) => r.user.includes("Rosa") || r.user.includes("umbrellas"))).toBe(false);
    expect(key.checks.edited.fromWeddingA).toEqual([]);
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
    expect(key.unreadableReplies).toEqual([{ step: "rules-carousel", file: path.join("failed-replies", "rules-carousel-1.txt") }]);
    expect(await readFile(path.join(folder, "failed-replies", "rules-carousel-1.txt"), "utf8")).toContain("plain coloured squares");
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
