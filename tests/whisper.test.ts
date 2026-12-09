import { DEFAULT_WRITING_RULES } from "@/lib/writingRules";
import { chmod, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { existsSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { GET as getSettingsRoute, PATCH as patchSettingsRoute } from "@/app/api/settings/route";
import { getSettings, updateSettings } from "@/lib/settings";
import { createProject } from "@/lib/store";
import { getTranscriptionProvider, transcriptionProviderName } from "@/lib/transcription/provider";
import { WhisperProvider, whisperMissing, whisperPrompt } from "@/lib/transcription/whisper";
import { transcribeAudio } from "@/lib/voice";
import { useTempDataDir } from "./helpers";

// connection() only works inside a real Next request; it marks the route as dynamic.
vi.mock("next/server", () => ({ connection: async () => undefined }));

/** Stand-ins for ffmpeg and whisper-cli, so the tests run anywhere. */
const FAKE_FFMPEG = `#!/bin/sh
prev=""; in=""; out=""
for a in "$@"; do [ "$prev" = "-i" ] && in="$a"; prev="$a"; out="$a"; done
cp "$in" "$out"
`;
const FAKE_WHISPER = `#!/bin/sh
prev=""; prompt=""; file=""
for a in "$@"; do [ "$prev" = "--prompt" ] && prompt="$a"; [ "$prev" = "-f" ] && file="$a"; prev="$a"; done
printf '%s\\n%s\\n' "$prompt" "$file" > "$FAKE_LOG"
[ -n "$FAKE_FAIL" ] && { echo "model crashed" >&2; exit 1; }
echo " [BLANK_AUDIO] Juhi and Aman got married under the mandap."
`;

const saved = { ...process.env };
let tools: string;

beforeEach(async () => {
  tools = await mkdtemp(path.join(os.tmpdir(), "cc-fake-whisper-"));
  await writeFile(path.join(tools, "ffmpeg"), FAKE_FFMPEG);
  await writeFile(path.join(tools, "whisper-cli"), FAKE_WHISPER);
  await writeFile(path.join(tools, "model.bin"), "model");
  await chmod(path.join(tools, "ffmpeg"), 0o755);
  await chmod(path.join(tools, "whisper-cli"), 0o755);
  Object.assign(process.env, {
    FFMPEG: path.join(tools, "ffmpeg"),
    WHISPER_CLI: path.join(tools, "whisper-cli"),
    WHISPER_MODEL: path.join(tools, "model.bin"),
    FAKE_LOG: path.join(tools, "log.txt"),
  });
  delete process.env.ELEVENLABS_API_KEY;
  delete process.env.TRANSCRIPTION_PROVIDER;
  delete process.env.FAKE_FAIL;
});

afterEach(async () => {
  // Restore in place. Replacing process.env with a plain copy can leave
  // child processes (the fake ffmpeg and whisper-cli) reading the real
  // environment instead, so a later test's FAKE_FAIL would not reach them.
  for (const key of Object.keys(process.env)) if (!(key in saved)) delete process.env[key];
  Object.assign(process.env, saved);
  await rm(tools, { recursive: true, force: true });
});

const INPUT = { bytes: Buffer.alloc(32_044 * 2), mimeType: "audio/webm", keyterms: ["Juhi", "Aman"] };

describe("Whisper on this Mac", () => {
  it("transcribes with the project's names as a prompt and deletes the temporary audio", async () => {
    const result = await new WhisperProvider().transcribe(INPUT);
    expect(result.text).toBe("Juhi and Aman got married under the mandap.");
    expect(result.remoteTranscriptDeleted).toBeNull();
    expect(result.tokens[0]).toEqual({ text: "Juhi", start: null, end: null, type: "word" });
    const [prompt, file] = (await readFile(process.env.FAKE_LOG!, "utf8")).trim().split("\n");
    expect(prompt).toBe(whisperPrompt(["Juhi", "Aman"]));
    expect(prompt).toContain("Juhi, Aman");
    // The converted audio existed while Whisper ran and is gone now.
    expect(file).toMatch(/cc-voice-.*note\.wav$/);
    expect(existsSync(path.dirname(file))).toBe(false);
  });

  it("deletes the temporary audio when Whisper fails too", async () => {
    process.env.FAKE_FAIL = "1";
    await expect(new WhisperProvider().transcribe(INPUT)).rejects.toMatchObject({ code: "TRANSCRIPTION_FAILED" });
    const [, file] = (await readFile(process.env.FAKE_LOG!, "utf8")).trim().split("\n");
    expect(existsSync(path.dirname(file))).toBe(false);
  });

  it("says what is missing when it is not set up", async () => {
    process.env.WHISPER_MODEL = path.join(tools, "missing.bin");
    expect(whisperMissing()).toBe("the Whisper model has not been downloaded");
    await expect(new WhisperProvider().transcribe(INPUT)).rejects.toMatchObject({ code: "TRANSCRIPTION_NOT_CONFIGURED" });
  });
});

describe("choosing where transcription happens", () => {
  useTempDataDir();

  it("uses this Mac by default when Whisper is installed, and the cloud otherwise", () => {
    expect(transcriptionProviderName("auto")).toBe("whisper");
    process.env.ELEVENLABS_API_KEY = "k";
    process.env.CC_CLOUD_TRANSCRIPTION = "on";
    expect(transcriptionProviderName("auto")).toBe("whisper");
    expect(transcriptionProviderName("cloud")).toBe("elevenlabs");
    process.env.WHISPER_MODEL = path.join(tools, "missing.bin");
    expect(transcriptionProviderName("auto")).toBe("elevenlabs");
    expect(transcriptionProviderName("local")).toBe("whisper");
    process.env.TRANSCRIPTION_PROVIDER = "mock";
    expect(transcriptionProviderName("local")).toBe("mock");
  });

  it("with cloud transcription off, falls back to the placeholder instead of the cloud", () => {
    process.env.ELEVENLABS_API_KEY = "k";
    process.env.WHISPER_MODEL = path.join(tools, "missing.bin");
    expect(transcriptionProviderName("auto")).toBe("mock");
    expect(transcriptionProviderName("cloud")).toBe("mock");
  });

  it("saves the setting and uses it for recordings", async () => {
    expect((await getSettings()).transcription).toBe("auto");
    await updateSettings({ transcription: "cloud" });
    expect((await getTranscriptionProvider((await getSettings()).transcription)).name).toBe("mock");
    const project = await createProject("Ana and Theo");
    const cloud = await transcribeAudio(project.id, { bytes: Buffer.from("audio"), mimeType: "audio/webm" });
    expect(cloud.transcription.provider).toBe("mock");

    await updateSettings({ transcription: "auto" });
    const local = await transcribeAudio(project.id, { bytes: Buffer.alloc(40_000), mimeType: "audio/webm" });
    expect(local.transcription.provider).toBe("whisper");
    await expect(updateSettings({ transcription: "everywhere" })).rejects.toMatchObject({ status: 400 });
  });

  it("reports what is installed through the settings route", async () => {
    const body = await (await getSettingsRoute(new Request("http://localhost/api/settings"))).json();
    expect(body).toEqual({ settings: { transcription: "auto", platforms: ["instagram"], writing: DEFAULT_WRITING_RULES, googleReview: "", exportDrafts: true, standing: [] }, transcription: { active: "whisper", localReady: true, cloudReady: false, cloudAllowed: false },
      platformLimit: null,
      testingTools: false,
      hosted: false,
    });
    const patched = await patchSettingsRoute(
      new Request("http://localhost/api/settings", { method: "PATCH", body: JSON.stringify({ transcription: "cloud" }) }),
    );
    expect((await patched.json()).transcription.active).toBe("mock");
  });
});
