import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { adherence, decide, readRuns, summarise, type RunResult } from "../experiments/learning-transfer/summary";
import { dataDir } from "@/lib/store";
import { useTempDataDir } from "./helpers";

const clean = { bannedWords: [], narrativeOpensWithWeather: false, blogOpensWithWeather: false, captionSentences: 3, captionEmoji: 1, captionEmojiOnlyAtEnd: true, fromWeddingA: [], explainingPhrases: [], namesNotInFacts: [] };

function run(rank: [number, number, number, number], adh: [number, number, number, number] = [5, 6, 6, 6]): RunResult {
  const arms = ["control", "prompt", "edit", "soft"] as const;
  const per = <T>(xs: T[]) => Object.fromEntries(arms.map((a, i) => [a, xs[i]])) as Record<(typeof arms)[number], T>;
  return { folder: "f", wedding: "w", rank: per(rank), natural: {}, adherence: per(adh), dollars: per([0.1, 0.1, 0.15, 0.1]), seconds: per([30, 30, 45, 30]), editorRejected: 0, rewrittenShare: 0.05 };
}

describe("the agreed decision rule", () => {
  it("needs six judged runs", () => {
    expect(decide([run([2, 3, 1, 4])]).verdict).toMatch(/Not enough runs yet: 1 of 6/);
  });

  it("makes the edit arm the default when it beats prompt in two thirds of runs, follows lessons as well, and is not last more than control", () => {
    const runs = [run([2, 3, 1, 4]), run([2, 3, 1, 4]), run([1, 3, 2, 4]), run([2, 3, 1, 4]), run([3, 1, 2, 4]), run([4, 2, 1, 3])];
    const { verdict, qualifies } = decide(runs);
    expect(qualifies).toEqual({ edit: true, soft: false });
    expect(verdict).toBe('Make "edit" the default.');
  });

  it("refuses an arm that wins on taste but follows the lessons worse than prompt", () => {
    const runs = Array.from({ length: 6 }, () => run([2, 3, 1, 4], [5, 6, 5, 6]));
    expect(decide(runs).qualifies.edit).toBe(false);
  });

  it("keeps prompt when neither qualifies", () => {
    const runs = Array.from({ length: 6 }, () => run([1, 2, 3, 4]));
    expect(decide(runs).verdict).toBe('Neither qualifies. Keep "prompt" and rethink.');
  });

  it("counts mechanical lessons followed", () => {
    expect(adherence(clean)).toBe(6);
    expect(adherence({ ...clean, captionSentences: 8, narrativeOpensWithWeather: true })).toBe(4);
  });
});

describe("reading judged runs", () => {
  useTempDataDir();

  it("reads ranks from the review sheet and skips unjudged and older runs", async () => {
    const out = dataDir();
    const key = {
      "version-1": "soft",
      "version-2": "edit",
      "version-3": "control",
      "version-4": "prompt",
      wedding: { number: 2, name: "Imani and Theo (fictional)" },
      checks: { control: clean, prompt: clean, edit: { ...clean, captionSentences: 9 }, soft: clean },
      cost: { control: { dollars: 0.1, seconds: 30 }, prompt: { dollars: 0.1, seconds: 31 }, edit: { dollars: 0.14, seconds: 44 }, soft: { dollars: 0.1, seconds: 30 } },
      editor: { perDraft: { narrative: { rejected: 1 } }, rewrittenShare: 0.04 },
    };
    const write = async (name: string, review: string, k: object = key) => {
      await mkdir(path.join(out, name, "key"), { recursive: true });
      await writeFile(path.join(out, name, "key", "key.json"), JSON.stringify(k));
      await writeFile(path.join(out, name, "review.md"), review);
    };
    await write("a-judged", "| Rank (1 = best) | 2 | 1 | 3 | 4 |\n| Natural (1–5) | 4 | 5 | 3 | 2 |\n");
    await write("b-unjudged", "| Rank (1 = best) | | | | |\n");
    await write("c-three-way", "| Rank | 1 | 2 | 3 |\n", { "version-1": "rules" });

    const runs = await readRuns(out);
    expect(runs).toHaveLength(1);
    expect(runs[0]).toMatchObject({
      wedding: "Imani and Theo (fictional)",
      rank: { soft: 2, edit: 1, control: 3, prompt: 4 },
      natural: { soft: 4, edit: 5, control: 3, prompt: 2 },
      adherence: { edit: 5, prompt: 6 },
      editorRejected: 1,
    });
    expect(summarise(runs)).toContain("Not enough runs yet: 1 of 6");
  });
});
