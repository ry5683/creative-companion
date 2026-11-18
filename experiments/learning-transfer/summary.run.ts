import path from "node:path";
import { it } from "vitest";
import { readRuns, summarise } from "./summary";

it("summarises the judged runs", async () => {
  const runs = await readRuns(path.resolve("experiments/learning-transfer/output"));
  console.log(`\n${summarise(runs)}`);
});
