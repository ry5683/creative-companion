import path from "node:path";
import { defineConfig } from "vitest/config";

export default defineConfig({
  resolve: { alias: { "@": path.resolve(import.meta.dirname, "src") } },
  test: {
    environment: "node",
    include: ["tests/**/*.test.{ts,mjs}"],
    // Tests must not pick up a real Whisper install on the machine running them.
    env: { WHISPER_MODEL: "/nonexistent/whisper-model.bin" },
  },
});
