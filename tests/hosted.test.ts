import { readFileSync } from "node:fs";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { transcriptionProviderName } from "@/lib/transcription/provider";

afterEach(() => {
  delete process.env.CC_STORAGE;
  delete process.env.CC_CLOUD_TRANSCRIPTION;
  delete process.env.ELEVENLABS_API_KEY;
});

describe("hosted transcription", () => {
  it("always uses ElevenLabs when hosted, whatever the saved setting says", () => {
    process.env.CC_STORAGE = "supabase";
    process.env.CC_CLOUD_TRANSCRIPTION = "on";
    process.env.ELEVENLABS_API_KEY = "test";
    for (const setting of ["auto", "local", "cloud"] as const) {
      expect(transcriptionProviderName(setting)).toBe("elevenlabs");
    }
  });

  it("has no transcriber when hosted without cloud transcription (and refuses rather than faking one)", () => {
    process.env.CC_STORAGE = "supabase";
    expect(transcriptionProviderName("local")).toBe("mock");
  });

  it("leaves the local version's choice alone", () => {
    expect(transcriptionProviderName("local")).toBe("whisper");
  });
});

describe("hosting limits", () => {
  it("lets every route that calls the AI run long enough", () => {
    const root = path.resolve(import.meta.dirname, "../src/app/api");
    for (const route of [
      "projects/[id]/generate/route.ts",
      "projects/[id]/revise/route.ts",
      "projects/[id]/not-quite/route.ts",
      "projects/[id]/your-words/route.ts",
      "projects/[id]/questions/route.ts",
      "studio/extract/route.ts",
      "projects/[id]/transcribe/route.ts",
      "projects/[id]/edit-lesson/route.ts",
      "projects/[id]/people/route.ts",
      "projects/[id]/suggest-details/route.ts",
      "transcribe/route.ts",
      "shoots/names/route.ts",
      "projects/[id]/seen/route.ts",
      "projects/[id]/seo/route.ts",
    ]) {
      expect(readFileSync(path.join(root, route), "utf8"), route).toMatch(/export const maxDuration = 300;/);
    }
  });
});
