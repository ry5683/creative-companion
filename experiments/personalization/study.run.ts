import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { it } from "vitest";
import { getProvider } from "@/lib/ai/provider";
import { CREATORS } from "./creators";
import { scoreExamples } from "./examples";
import { measureJourneys, meaningMatcher, scorePairs, scoreScopes } from "./measure";
import { report } from "./report";
import { measured, measureVoices, type CallLog } from "./voice";

/**
 * Runs the whole personalization study and writes report.md to a dated
 * folder under output/ (git-ignored). Uses its own data folder there, so the
 * app's own shoots are never touched. With an AI key in .env.local the voice
 * check runs with the real model; without one it is skipped.
 */
it("runs the personalization study", async () => {
  try {
    process.loadEnvFile(path.resolve(".env.local"));
  } catch {
    // No .env.local: the placeholder writer is used and the voice check is skipped.
  }
  const folder = path.resolve("experiments/personalization/output", new Date().toISOString().replace(/[:.]/g, "-"));
  process.env.CC_DATA_DIR = path.join(folder, "data");
  await mkdir(process.env.CC_DATA_DIR, { recursive: true });

  const calls: CallLog[] = [];
  const base = await getProvider();
  const provider = measured(base, calls);
  const pairs = await scorePairs();
  const meaning = base.name === "mock" ? null : await scorePairs(meaningMatcher(provider));
  const scopes = await scoreScopes();
  const heldOut = await scoreScopes(undefined, "held-out");
  const { runs, scores } = await measureJourneys(CREATORS);
  const examples = await scoreExamples(runs);
  // The same captions written twice: from the profile alone, then with examples of their own writing.
  const voices = base.name === "mock" ? null : await measureVoices(runs, provider);
  const withExamples = base.name === "mock" ? null : await measureVoices(runs, provider, { examples: true });

  const text = report({ provider: base.name, pairs, meaning, scopes, heldOut, journeys: scores, examples, voices, withExamples, calls });
  await writeFile(path.join(folder, "report.md"), text);
  console.log(`\n${text}\nSaved to ${path.join(folder, "report.md")}\n`);
});
