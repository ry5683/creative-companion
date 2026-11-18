import path from "node:path";
import { it } from "vitest";
import { runComparison } from "./compare";

it("compares transcription engines", async () => {
  try {
    process.loadEnvFile(path.resolve(".env.local"));
  } catch {
    // No .env.local: the ElevenLabs baseline is skipped.
  }
  const here = path.resolve("experiments/transcription-compare");
  const { folder, results, missing } = await runComparison({
    recordings: path.join(here, "recordings"),
    outDir: path.join(here, "output"),
  });
  const ran = results.filter((r) => !r.skipped).map((r) => r.engine);
  const skipped = results.filter((r) => r.skipped).map((r) => `${r.engine}: ${r.skipped}`);
  console.log(
    `\nRan: ${ran.join(", ") || "nothing"}\n` +
      (skipped.length ? `Skipped:\n  ${skipped.join("\n  ")}\n` : "") +
      (missing.length ? `Not recorded yet: ${missing.join(", ")}\n` : "") +
      `\nOpen ${path.join(folder, "results.md")}\n`,
  );
});
