import path from "node:path";
import { defineConfig } from "vitest/config";

// Run through the test runner only because it already understands this
// project's TypeScript. It is not part of `npm test`.
export default defineConfig({
  resolve: { alias: { "@": path.resolve(import.meta.dirname, "../../src") } },
  test: {
    // Show the messages this script prints. Vitest hides them by default.
    silent: false,
    environment: "node",
    include: ["experiments/transcription-compare/compare.run.ts"],
    // Ten clips through five engines, plus first-run model downloads.
    testTimeout: 3_600_000,
  },
});
