import path from "node:path";
import { defineConfig } from "vitest/config";

// Run through the test runner only because it already understands this
// project's TypeScript. Not part of `npm test`.
export default defineConfig({
  resolve: { alias: { "@": path.resolve(import.meta.dirname, "../../src") } },
  test: {
    silent: false,
    environment: "node",
    include: ["experiments/personalization/study.run.ts"],
    testTimeout: 900_000,
  },
});
