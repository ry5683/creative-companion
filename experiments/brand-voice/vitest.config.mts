import path from "node:path";
import { defineConfig } from "vitest/config";

// The comparison is run through the test runner only because it already
// understands this project's TypeScript. It is not part of `npm test`.
export default defineConfig({
  resolve: { alias: { "@": path.resolve(import.meta.dirname, "../../src") } },
  test: {
    // Show the messages these scripts print, such as where the output went and
    // whether the placeholder writer was used. Vitest hides them by default.
    silent: false,
    environment: "node",
    include: ["experiments/brand-voice/compare.run.ts"],
    testTimeout: 600_000,
  },
});
