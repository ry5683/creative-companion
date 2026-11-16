import path from "node:path";
import { it } from "vitest";
import { getProvider } from "@/lib/ai/provider";
import { runComparison } from "./compare";

it("writes the comparison files", async () => {
  try {
    process.loadEnvFile(path.resolve(".env.local"));
  } catch {
    // No .env.local: the placeholder writer is used.
  }
  const projectId = process.env.PROJECT_ID;
  if (!projectId) throw new Error("Set PROJECT_ID to the id in the project's address, e.g. PROJECT_ID=1234... npm run compare:voice");
  const out = await runComparison({
    projectId,
    provider: await getProvider(),
    outDir: path.resolve("experiments/brand-voice/output"),
  });
  console.log(`\nWrote the versions, review.md and key.json to:\n${out}\nRead the versions before opening key.json.\n`);
});
