import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { SMALL_MODEL_KINDS, costOf } from "@/lib/admin/costs";
import { billedInputTokens } from "@/lib/ai/anthropic";

/** Every .ts file under src. */
function files(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    return statSync(path).isDirectory() ? files(path) : path.endsWith(".ts") ? [path] : [];
  });
}

describe("AI cost", () => {
  it("prices every small-model call kind at small-model rates, and only those", () => {
    const small = new Set<string>();
    for (const file of files("src")) {
      const text = readFileSync(file, "utf8");
      // Each call: from `.complete({` to its closing `})`.
      for (const match of text.matchAll(/\.complete\(\{([\s\S]*?)\}\)/g)) {
        const kind = /kind: "([\w-]+)"/.exec(match[1])?.[1];
        if (kind && /size: "small"/.test(match[1])) small.add(kind);
      }
    }
    expect([...small].sort()).toEqual([...SMALL_MODEL_KINDS].sort());
  });

  it("counts cache writes and reads at what they're billed", () => {
    expect(billedInputTokens({ input_tokens: 100, cache_creation_input_tokens: 1000, cache_read_input_tokens: 0 })).toBe(1350);
    expect(billedInputTokens({ input_tokens: 100, cache_creation_input_tokens: 0, cache_read_input_tokens: 1000 })).toBe(200);
    expect(billedInputTokens(undefined)).toBe(0);
    // A cached shoot costs far less on its second draft.
    expect(costOf("carousel", billedInputTokens({ input_tokens: 500, cache_read_input_tokens: 14_000 }), 2000)).toBeLessThan(
      costOf("carousel", 14_500, 2000) / 1.5,
    );
  });
});
