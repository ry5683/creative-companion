import path from "node:path";
import { it } from "vitest";
import { getProvider } from "@/lib/ai/provider";
import { runNextStep } from "./question";

it("runs the next step of the one-question experiment", async () => {
  try {
    process.loadEnvFile(path.resolve(".env.local"));
  } catch {
    // No .env.local: the placeholder writer is used.
  }
  const projectId = process.env.PROJECT_ID;
  if (!projectId) throw new Error("Set PROJECT_ID to the id in the project's address, e.g. PROJECT_ID=1234... npm run experiment:question");
  const provider = await getProvider();
  const result = await runNextStep({ projectId, provider, outDir: path.resolve("experiments/one-question/output") });
  const placeholder = provider.name === "mock" ? "\n(PLACEHOLDER WRITER: no AI key was found, so this result means nothing.)\n" : "";
  const question = `\nAbout photo ${result.question.photoNumber} (${result.question.fileName}):\n  ${result.question.question}\n`;

  if (result.step === "asked") {
    console.log(`${placeholder}${question}\nType the answer into this file and save it:\n  ${path.join(result.folder, "answer.txt")}\nThen run the same command again.\n`);
  } else if (result.step === "waiting") {
    console.log(`${placeholder}${question}\nStill waiting for an answer in:\n  ${path.join(result.folder, "answer.txt")}\n`);
  } else {
    console.log(`${placeholder}\nWrote version-1.md, version-2.md and review.md to:\n  ${result.folder}\nRead both versions before opening key.json.\n`);
  }
});
