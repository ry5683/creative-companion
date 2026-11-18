import path from "node:path";
import { defineConfig } from "vitest/config";

// Run through the test runner only because it already understands this
// project's TypeScript. Not part of `npm test`. SCRIPT picks the file.
export default defineConfig({
  resolve: { alias: { "@": path.resolve(import.meta.dirname, "../../src") } },
  test: {
    // Show the messages these scripts print, such as where the output went and
    // whether the placeholder writer was used. Vitest hides them by default.
    silent: false,
    environment: "node",
    include: [`experiments/learning-transfer/${process.env.SCRIPT === "seed" ? "seed" : process.env.SCRIPT === "summary" ? "summary" : "transfer"}.run.ts`],
    testTimeout: 900_000,
  },
});
