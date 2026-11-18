import path from "node:path";
import { it } from "vitest";
import { getProvider } from "@/lib/ai/provider";
import { runTransfer } from "./transfer";

it("writes the transfer comparison", async () => {
  try {
    process.loadEnvFile(path.resolve(".env.local"));
  } catch {
    // No .env.local: the placeholder writer is used and the result means nothing.
  }
  const provider = await getProvider();
  const folder = await runTransfer({ provider, outDir: path.resolve("experiments/learning-transfer/output") });
  console.log(
    `\n${provider.name === "mock" ? "PLACEHOLDER WRITER: no AI key was read, so this result means nothing.\n" : ""}` +
      `Wrote version-1.md, version-2.md and review.md to:\n${folder}\nRead both versions before opening the key folder.\n`,
  );
});
