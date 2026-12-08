import { afterEach, describe, expect, it, vi } from "vitest";
import { MAX_SPEECH_CHARS, speechAvailable, speechText, synthesize } from "@/lib/speech";
import { spokenLine } from "@/lib/talk";

/** The companion talking back (lib/speech on the server, lib/talk in the browser). */

afterEach(() => vi.unstubAllEnvs());

describe("what the companion says", () => {
  it("keeps replies short and human, and stays quiet for what you can see", () => {
    expect(spokenLine("Pressed Edit the caption.", "ok")).toBe("Done.");
    expect(spokenLine("Your reel script is ready.", "ok")).toBe("Your reel script is ready.");
    expect(spokenLine("Scrolled.", "ok")).toBe("");
    expect(spokenLine("Going there…", "working")).toBe("");
    expect(spokenLine("Writing…", "working")).toBe("On it.");
    expect(spokenLine("The social post: approve it.", "pending")).toBe("Got it.");
    expect(spokenLine("No “purple” button here.", "miss")).toBe("No purple button here.");
  });
});

describe("the spoken reply on the server", () => {
  it("takes one short line only", () => {
    expect(speechText("  Done.  ")).toBe("Done.");
    expect(() => speechText("")).toThrow();
    expect(() => speechText(42)).toThrow();
    expect(() => speechText("x".repeat(MAX_SPEECH_CHARS + 1))).toThrow();
  });

  it("is off unless cloud voice is on and a key is set, and then says so plainly", async () => {
    vi.stubEnv("CC_CLOUD_TRANSCRIPTION", "");
    vi.stubEnv("ELEVENLABS_API_KEY", "k");
    expect(speechAvailable()).toBe(false);
    await expect(synthesize("Hi")).rejects.toMatchObject({ status: 404, code: "SPEECH_UNAVAILABLE" });
  });

  it("asks ElevenLabs for speech with the speaking key, sending only the reply", async () => {
    vi.stubEnv("CC_CLOUD_TRANSCRIPTION", "on");
    vi.stubEnv("ELEVENLABS_API_KEY", "transcribe-only");
    vi.stubEnv("ELEVENLABS_TTS_API_KEY", "speak-only");
    const fetcher = vi.fn<(url: string | URL | Request, init?: RequestInit) => Promise<Response>>(async () => new Response(new Uint8Array([1, 2, 3])));
    const audio = await synthesize("Your posts are ready.", undefined, fetcher as unknown as typeof fetch);
    expect(new Uint8Array(audio)).toEqual(new Uint8Array([1, 2, 3]));
    const [url, init] = fetcher.mock.calls[0];
    expect(String(url)).toMatch(/^https:\/\/api\.elevenlabs\.io\/v1\/text-to-speech\//);
    expect((init?.headers as Record<string, string>)["xi-api-key"]).toBe("speak-only");
    expect(JSON.parse(String(init?.body))).toMatchObject({ text: "Your posts are ready." });
  });

  it("reports a refusal without passing on ElevenLabs' details", async () => {
    vi.stubEnv("CC_CLOUD_TRANSCRIPTION", "on");
    vi.stubEnv("ELEVENLABS_API_KEY", "k");
    const fetcher = vi.fn(async () => new Response("{\"detail\":\"missing permission\"}", { status: 401 }));
    await expect(synthesize("Hi", undefined, fetcher as unknown as typeof fetch)).rejects.toMatchObject({ code: "SPEECH_FAILED" });
  });
});
