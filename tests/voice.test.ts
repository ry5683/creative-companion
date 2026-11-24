import { readdir } from "node:fs/promises";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { POST as transcribeRoute } from "@/app/api/projects/[id]/transcribe/route";
import { MockProvider } from "@/lib/ai/mock";
import { AppError } from "@/lib/errors";
import { buildContext, buildNarrativePrompt } from "@/lib/prompts";
import {
  SPEAKING_CUES,
  describeMicrophoneError,
  formatClock,
  minutesBetween,
  pickRecordingType,
} from "@/lib/recording";
import { applyPatch, generateDraft } from "@/lib/service";
import { createProject, dataDir, getProject } from "@/lib/store";
import { ElevenLabsProvider } from "@/lib/transcription/elevenlabs";
import { MockTranscriptionProvider } from "@/lib/transcription/mock";
import {
  cloudReady,
  readableText,
  transcriptionProviderName,
  type TranscriptionInput,
  type TranscriptionProvider,
  type TranscriptionResult,
} from "@/lib/transcription/provider";
import type { NoteTranscription } from "@/lib/types";
import { buildKeyterms, transcribeAudio } from "@/lib/voice";
import { useTempDataDir } from "./helpers";

const AUDIO = { bytes: Buffer.from("not really audio"), mimeType: "audio/webm;codecs=opus" };

function scripted(result: Partial<TranscriptionResult>, seen: TranscriptionInput[] = []): TranscriptionProvider {
  return {
    name: "scripted",
    model: "test-model",
    async transcribe(input) {
      seen.push(input);
      return { text: "", tokens: [], language: "eng", durationSeconds: 4, remoteTranscriptDeleted: true, ...result };
    },
  };
}

const TRANSCRIPTION: NoteTranscription = {
  provider: "scripted",
  model: "test-model",
  durationSeconds: 6,
  language: "eng",
  transcribedAt: "2026-11-15T00:00:00.000Z",
  tokens: [
    { text: "Her", start: 0, end: 0.2, type: "word" },
    { text: "dad", start: 0.3, end: 0.5, type: "word" },
    { text: "(laughs)", start: 0.6, end: 1.4, type: "audio_event" },
    { text: "danced", start: 3.9, end: 4.3, type: "word" },
  ],
};

async function listFiles(dir: string): Promise<string[]> {
  return (await readdir(dir, { recursive: true })).sort();
}

describe("voice notes", () => {
  useTempDataDir();
  afterEach(() => {
    vi.unstubAllGlobals();
    delete process.env.ELEVENLABS_API_KEY;
    delete process.env.TRANSCRIPTION_PROVIDER;
  });

  it("returns a transcript for review without saving anything or writing audio to disk", async () => {
    const project = await createProject("Maya and Jordan");
    const before = await listFiles(dataDir());
    const result = await transcribeAudio(project.id, AUDIO, {
      provider: scripted({ text: "  Her dad danced all night.  ", tokens: TRANSCRIPTION.tokens }),
    });
    expect(result.text).toBe("Her dad danced all night.");
    expect(result.transcription.provider).toBe("scripted");
    expect(result.transcription.tokens).toHaveLength(4);
    expect(result.remoteTranscriptDeleted).toBe(true);
    expect(await listFiles(dataDir())).toEqual(before);
    expect((await getProject(project.id)).notes).toEqual([]);
  });

  it("passes confirmed names to the transcriber as spelling hints", async () => {
    const project = await createProject("Test");
    await applyPatch(project.id, {
      details: [
        { label: "Couple", value: "Saoirse and Thibault" },
        { label: "Venue", value: "Rosewood Barn, Temecula" },
        { label: "Date", value: "12/10/2026" },
      ],
    });
    const seen: TranscriptionInput[] = [];
    await transcribeAudio(project.id, AUDIO, { provider: scripted({ text: "Hello." }, seen) });
    expect(seen[0].mimeType).toBe("audio/webm");
    expect(seen[0].keyterms).toEqual(["Saoirse", "Thibault", "Rosewood Barn", "Temecula"]);
    expect(buildKeyterms(await getProject(project.id))).not.toContain("12/10/2026");
  });

  it("reports an empty transcript instead of saving a blank note", async () => {
    const project = await createProject("Test");
    await expect(transcribeAudio(project.id, AUDIO, { provider: scripted({ text: "   " }) })).rejects.toMatchObject({
      status: 400,
      code: "NO_SPEECH",
    });
  });

  it("rejects empty, oversized and non-audio uploads before calling the provider", async () => {
    const project = await createProject("Test");
    const seen: TranscriptionInput[] = [];
    const provider = scripted({ text: "Hello." }, seen);
    await expect(transcribeAudio(project.id, { bytes: Buffer.alloc(0), mimeType: "audio/webm" }, { provider })).rejects.toMatchObject({ code: "EMPTY_RECORDING" });
    await expect(transcribeAudio(project.id, { bytes: Buffer.from("x"), mimeType: "image/jpeg" }, { provider })).rejects.toMatchObject({ status: 400 });
    await expect(transcribeAudio(project.id, { bytes: Buffer.alloc(15 * 1024 * 1024 + 1), mimeType: "audio/mp4" }, { provider })).rejects.toMatchObject({ status: 400 });
    expect(seen).toHaveLength(0);
  });

  it("passes a provider failure on and leaves the project untouched", async () => {
    const project = await createProject("Test");
    const failing: TranscriptionProvider = {
      name: "failing",
      model: "x",
      async transcribe() {
        throw new AppError(502, "TRANSCRIPTION_FAILED", "The transcription service returned an error (500). Try again.");
      },
    };
    await expect(transcribeAudio(project.id, AUDIO, { provider: failing })).rejects.toMatchObject({ status: 502, code: "TRANSCRIPTION_FAILED" });
    expect((await getProject(project.id)).notes).toEqual([]);
  });

  it("the route answers a request with no recording with a clear error", async () => {
    const project = await createProject("Test");
    const response = await transcribeRoute(
      new Request("http://localhost/api", { method: "POST", body: new FormData() }),
      { params: Promise.resolve({ id: project.id }) },
    );
    expect(response.status).toBe(400);
    expect((await response.json()).error.message).toMatch(/No recording/);
  });

  it("the route transcribes an upload with the placeholder transcriber when no key is set", async () => {
    const project = await createProject("Test");
    const form = new FormData();
    form.append("audio", new File([new Uint8Array([1, 2, 3])], "voice-note", { type: "audio/webm;codecs=opus" }));
    const response = await transcribeRoute(new Request("http://localhost/api", { method: "POST", body: form }), {
      params: Promise.resolve({ id: project.id }),
    });
    expect(response.status).toBe(200);
    const body = await response.json();
    expect(body.transcript.text).toMatch(/placeholder transcript/);
    expect(body.transcript.transcription.provider).toBe("mock");
    expect(body.transcript.remoteTranscriptDeleted).toBeNull();
  });

  it("saves the corrected transcript as a voice note and keeps its origin when edited later", async () => {
    const project = await createProject("Test");
    const saved = await applyPatch(project.id, {
      notes: [
        { text: "A typed note." },
        { id: "voice-1", text: "Her dad danced all night. (corrected)", source: "voice", transcription: TRANSCRIPTION },
      ],
    });
    expect(saved.notes[0].source).toBe("manual");
    expect(saved.notes[0].transcription).toBeUndefined();
    expect(saved.notes[1]).toMatchObject({ source: "voice", text: "Her dad danced all night. (corrected)" });
    expect(saved.notes[1].transcription?.tokens).toHaveLength(4);

    // The autosave sends only id and text; origin and timing data survive.
    const edited = await applyPatch(project.id, {
      notes: saved.notes.map((note) => ({ id: note.id, text: `${note.text} Edited.` })),
    });
    expect(edited.notes[1].source).toBe("voice");
    expect(edited.notes[1].text).toMatch(/Edited\.$/);
    expect(edited.notes[1].transcription).toEqual(saved.notes[1].transcription);

    // A typed note cannot be relabelled as spoken after the fact.
    const relabelled = await applyPatch(project.id, {
      notes: edited.notes.map((note) => ({ id: note.id, text: note.text, source: "voice", transcription: TRANSCRIPTION })),
    });
    expect(relabelled.notes[0].source).toBe("manual");
    expect(relabelled.notes[0].transcription).toBeUndefined();
  });

  it("sends the writing AI the note text only, never sounds, pauses or timing", async () => {
    const project = await createProject("Test");
    const saved = await applyPatch(project.id, {
      notes: [{ text: "Her dad danced all night.", source: "voice", transcription: TRANSCRIPTION }],
    });
    for (const prompt of [buildContext(saved), buildNarrativePrompt(saved)]) {
      expect(prompt).toContain("Her dad danced all night.");
      expect(prompt).not.toMatch(/laugh|audio_event|pause|0\.6|tokens/i);
    }
    // And generation still works from a spoken note alone.
    const drafted = await generateDraft(project.id, "narrative", { provider: new MockProvider() });
    expect(drafted.narrative?.text).toBeTruthy();
  });

  it("records the first export time once", async () => {
    const project = await createProject("Test");
    const first = await applyPatch(project.id, { exported: true });
    expect(first.firstExportedAt).toBeTruthy();
    const second = await applyPatch(project.id, { exported: true });
    expect(second.firstExportedAt).toBe(first.firstExportedAt);
    expect(minutesBetween(first.createdAt, first.firstExportedAt)).toBe(0);
  });
});

describe("ElevenLabs provider", () => {
  // These tests exercise the cloud path, so this installation turns it on.
  beforeEach(() => {
    process.env.CC_CLOUD_TRANSCRIPTION = "on";
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    delete process.env.ELEVENLABS_API_KEY;
    delete process.env.TRANSCRIPTION_PROVIDER;
    delete process.env.CC_CLOUD_TRANSCRIPTION;
  });

  const SCRIBE_REPLY = {
    language_code: "eng",
    text: "Her dad (laughs) danced.",
    audio_duration_secs: 4.5,
    transcription_id: "tr_123",
    words: [
      { text: "Her", start: 0, end: 0.2, type: "word" },
      { text: " ", start: 0.2, end: 0.3, type: "spacing" },
      { text: "dad", start: 0.3, end: 0.5, type: "word" },
      { text: " ", start: 0.5, end: 0.6, type: "spacing" },
      { text: "(laughs)", start: 0.6, end: 1.4, type: "audio_event" },
      { text: " ", start: 1.4, end: 1.5, type: "spacing" },
      { text: "danced.", start: 3.9, end: 4.3, type: "word" },
    ],
  };

  function stubFetch(handler: (url: string, init: RequestInit) => Response | Promise<Response>) {
    const calls: { url: string; init: RequestInit }[] = [];
    vi.stubGlobal("fetch", async (url: string, init: RequestInit) => {
      calls.push({ url, init });
      return handler(url, init);
    });
    return calls;
  }

  it("sends the recording with the right settings, strips sounds from the text and deletes the transcript", async () => {
    process.env.ELEVENLABS_API_KEY = "test-key";
    const calls = stubFetch((_url, init) =>
      init.method === "DELETE" ? new Response("{}") : Response.json(SCRIBE_REPLY),
    );
    const result = await new ElevenLabsProvider().transcribe({
      bytes: AUDIO.bytes,
      mimeType: "audio/webm",
      keyterms: ["Saoirse", "Rosewood Barn"],
    });

    expect(calls[0].url).toBe("https://api.elevenlabs.io/v1/speech-to-text");
    expect((calls[0].init.headers as Record<string, string>)["xi-api-key"]).toBe("test-key");
    const form = calls[0].init.body as FormData;
    expect(form.get("model_id")).toBe("scribe_v3");
    expect(form.get("tag_audio_events")).toBe("true");
    expect(form.get("timestamps_granularity")).toBe("word");
    expect(form.getAll("keyterms")).toEqual(["Saoirse", "Rosewood Barn"]);
    expect((form.get("file") as File).type).toBe("audio/webm");
    // This app never claims zero retention, so it must not send the
    // enterprise-only flag that would imply it.
    expect(form.has("enable_logging")).toBe(false);

    expect(result.text).toBe("Her dad danced.");
    expect(result.tokens.map((token) => token.type)).toEqual(["word", "word", "audio_event", "word"]);
    expect(result.durationSeconds).toBe(4.5);

    expect(calls[1].url).toBe("https://api.elevenlabs.io/v1/speech-to-text/transcripts/tr_123");
    expect(calls[1].init.method).toBe("DELETE");
    expect(result.remoteTranscriptDeleted).toBe(true);
  });

  it("says so when the transcript could not be deleted, without failing the note", async () => {
    process.env.ELEVENLABS_API_KEY = "test-key";
    stubFetch((_url, init) =>
      init.method === "DELETE" ? new Response("no", { status: 500 }) : Response.json(SCRIBE_REPLY),
    );
    const result = await new ElevenLabsProvider().transcribe({ bytes: AUDIO.bytes, mimeType: "audio/mp4", keyterms: [] });
    expect(result.text).toBe("Her dad danced.");
    expect(result.remoteTranscriptDeleted).toBe(false);
  });

  it("does not report deletion when the service gave no transcript id", async () => {
    process.env.ELEVENLABS_API_KEY = "test-key";
    const calls = stubFetch(() => Response.json({ ...SCRIBE_REPLY, transcription_id: undefined }));
    const result = await new ElevenLabsProvider().transcribe({ bytes: AUDIO.bytes, mimeType: "audio/webm", keyterms: [] });
    expect(calls).toHaveLength(1);
    expect(result.remoteTranscriptDeleted).toBe(false);
  });

  it("turns service failures into clear errors that never include the key", async () => {
    process.env.ELEVENLABS_API_KEY = "secret-key-value";
    const provider = new ElevenLabsProvider();
    const input = { bytes: AUDIO.bytes, mimeType: "audio/webm", keyterms: [] };

    for (const [status, code] of [[401, "TRANSCRIPTION_AUTH"], [429, "TRANSCRIPTION_BUSY"], [500, "TRANSCRIPTION_FAILED"]] as const) {
      stubFetch(() => new Response("{}", { status }));
      const error = await provider.transcribe(input).catch((cause) => cause);
      expect(error).toMatchObject({ code });
      expect(error.message).not.toContain("secret-key-value");
    }

    vi.stubGlobal("fetch", async () => {
      throw new TypeError("fetch failed");
    });
    await expect(provider.transcribe(input)).rejects.toMatchObject({ status: 503, code: "TRANSCRIPTION_UNREACHABLE" });

    delete process.env.ELEVENLABS_API_KEY;
    await expect(provider.transcribe(input)).rejects.toMatchObject({ code: "TRANSCRIPTION_NOT_CONFIGURED" });
  });

  it("chooses the provider from the environment", () => {
    expect(transcriptionProviderName()).toBe("mock");
    process.env.ELEVENLABS_API_KEY = "k";
    expect(transcriptionProviderName()).toBe("elevenlabs");
    process.env.TRANSCRIPTION_PROVIDER = "mock";
    expect(transcriptionProviderName()).toBe("mock");
  });

  it("the placeholder transcriber sends nothing anywhere", async () => {
    const calls = stubFetch(() => new Response("{}"));
    const result = await new MockTranscriptionProvider().transcribe();
    expect(result.text).toMatch(/placeholder/);
    expect(calls).toHaveLength(0);
  });
});

describe("cloud transcription lock (tester build)", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    delete process.env.ELEVENLABS_API_KEY;
    delete process.env.TRANSCRIPTION_PROVIDER;
    delete process.env.CC_CLOUD_TRANSCRIPTION;
  });

  it("never chooses the cloud unless CC_CLOUD_TRANSCRIPTION is on, even with a key", () => {
    process.env.ELEVENLABS_API_KEY = "k";
    expect(cloudReady()).toBe(false);
    expect(transcriptionProviderName("cloud")).toBe("mock");
    process.env.TRANSCRIPTION_PROVIDER = "elevenlabs";
    expect(transcriptionProviderName("cloud")).toBe("mock");
    process.env.CC_CLOUD_TRANSCRIPTION = "yes";
    expect(cloudReady()).toBe(false);
    process.env.CC_CLOUD_TRANSCRIPTION = "on";
    expect(cloudReady()).toBe(true);
  });

  it("the ElevenLabs provider refuses to send audio when cloud transcription is off", async () => {
    process.env.ELEVENLABS_API_KEY = "test-key";
    const calls: unknown[] = [];
    vi.stubGlobal("fetch", async (...args: unknown[]) => {
      calls.push(args);
      return new Response("{}");
    });
    await expect(
      new ElevenLabsProvider().transcribe({ bytes: AUDIO.bytes, mimeType: "audio/webm", keyterms: [] }),
    ).rejects.toMatchObject({ status: 403, code: "CLOUD_TRANSCRIPTION_OFF" });
    expect(calls).toHaveLength(0);
  });
});

describe("recorder helpers", () => {
  it("explains microphone failures in plain language", () => {
    expect(describeMicrophoneError({ name: "NotAllowedError" })).toMatch(/blocked/);
    expect(describeMicrophoneError({ name: "NotFoundError" })).toMatch(/No microphone/);
    expect(describeMicrophoneError({ name: "NotReadableError" })).toMatch(/Another app/);
    expect(describeMicrophoneError(new Error("odd"))).toMatch(/type your note/);
    expect(describeMicrophoneError(null)).toMatch(/type your note/);
  });

  it("picks WebM in Chrome, MP4 in Safari and the default otherwise", () => {
    expect(pickRecordingType(() => true)).toBe("audio/webm;codecs=opus");
    expect(pickRecordingType((type) => type === "audio/mp4")).toBe("audio/mp4");
    expect(pickRecordingType(() => false)).toBe("");
  });

  it("formats time and elapsed minutes", () => {
    expect(formatClock(0)).toBe("0:00");
    expect(formatClock(75)).toBe("1:15");
    expect(formatClock(300)).toBe("5:00");
    expect(minutesBetween("2026-11-15T10:00:00Z", "2026-11-15T10:07:40Z")).toBe(8);
    expect(minutesBetween("2026-11-15T10:00:00Z", undefined)).toBeNull();
  });

  it("rebuilds readable text without sounds or doubled spaces", () => {
    expect(
      readableText([
        { text: "Well", type: "word" },
        { text: " ", type: "spacing" },
        { text: "(sighs)", type: "audio_event" },
        { text: " ", type: "spacing" },
        { text: ",", type: "word" },
        { text: " ", type: "spacing" },
        { text: "yes.", type: "word" },
      ]),
    ).toBe("Well, yes.");
  });

  it("speaking prompts suggest topics and never state a feeling", () => {
    expect(SPEAKING_CUES).toHaveLength(3);
    for (const cue of SPEAKING_CUES) {
      expect(cue).not.toMatch(/\?|feel|felt|emotion|happy|sad|excited|moved/i);
    }
  });
});
