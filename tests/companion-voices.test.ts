import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanAccess, DEFAULT_ACCESS } from "@/lib/access";
import { elevenLabsVoice, speechVoice, synthesize } from "@/lib/speech";
import { browserPitch, DEFAULT_VOICE, pickBrowserVoice, sampleLine, switchWho, VOICES, voicesOf } from "@/lib/voices";

/** The voices the companion can speak in (lib/voices, Settings > Accessibility). */

afterEach(() => vi.unstubAllEnvs());

const apple = [
  { name: "Samantha", lang: "en-US" },
  { name: "Daniel", lang: "en-GB" },
  { name: "Aaron", lang: "en-US" },
  { name: "Serena (Premium)", lang: "en-GB" },
  { name: "Thomas", lang: "fr-FR" },
];
const windows = [
  { name: "Microsoft Aria Online (Natural) - English (United States)", lang: "en-US" },
  { name: "Microsoft Guy Online (Natural) - English (United States)", lang: "en-US" },
  { name: "Microsoft Sonia Online (Natural) - English (United Kingdom)", lang: "en-GB" },
  { name: "Microsoft Ryan Online (Natural) - English (United Kingdom)", lang: "en-GB" },
];
const chrome = [
  { name: "Google US English", lang: "en-US" },
  { name: "Google UK English Female", lang: "en-GB" },
  { name: "Google UK English Male", lang: "en-GB" },
];

describe("companion voices", () => {
  it("keep the voice he always had until someone picks another, and only take voices on the list", () => {
    expect(DEFAULT_ACCESS.voice).toBe("her-warm");
    expect(cleanAccess({ voice: "him-deep" }).voice).toBe("him-deep");
    expect(cleanAccess({ voice: "robot" }).voice).toBe(DEFAULT_VOICE);
    expect(cleanAccess({ voice: "toString" }).voice).toBe(DEFAULT_VOICE);
  });

  it("offer female and male voices, and switching keeps the same kind", () => {
    expect(voicesOf("her")).toHaveLength(3);
    expect(voicesOf("him")).toHaveLength(3);
    expect(switchWho("her-british", "him")).toBe("him-british");
    expect(switchWho("him-deep", "her")).toBe("her-bright");
    expect(switchWho("him-warm", "him")).toBe("him-warm");
    expect(sampleLine("him-warm", "Pip")).toContain("Pip");
    expect(sampleLine("her-warm", "  ")).toContain("your companion");
  });

  it("find a fitting built-in voice on Apple, Windows and Chrome", () => {
    expect(pickBrowserVoice(apple, "her-warm").voice?.name).toBe("Samantha");
    expect(pickBrowserVoice(apple, "him-warm").voice?.name).toBe("Aaron");
    expect(pickBrowserVoice(apple, "him-british").voice?.name).toBe("Daniel");
    expect(pickBrowserVoice(apple, "her-british").voice?.name).toBe("Serena (Premium)");
    expect(pickBrowserVoice(windows, "him-warm").voice?.name).toContain("Guy");
    expect(pickBrowserVoice(windows, "her-warm").voice?.name).toContain("Aria");
    expect(pickBrowserVoice(windows, "him-british").voice?.name).toContain("Ryan");
    // "Male" is inside "Female": the male pick must not land on the female voice.
    expect(pickBrowserVoice(chrome, "him-british").voice?.name).toBe("Google UK English Male");
    expect(pickBrowserVoice(chrome, "her-british").voice?.name).toBe("Google UK English Female");
  });

  it("shift the pitch when the device has no voice of the kind picked", () => {
    const onlyOne = [{ name: "English United States", lang: "en_US" }];
    const pick = pickBrowserVoice(onlyOne, "him-deep");
    expect(pick).toEqual({ voice: onlyOne[0], matched: false });
    expect(browserPitch("him-deep", pick.matched)).toBeLessThan(1);
    expect(browserPitch("her-warm", false)).toBeGreaterThan(1);
    expect(browserPitch("him-deep", true)).toBe(1);
    expect(pickBrowserVoice([], "her-warm").voice).toBeNull();
  });

  it("send ElevenLabs only voices from the list, with the env override for the usual one only", async () => {
    expect(speechVoice("him-british")).toBe("him-british");
    expect(speechVoice("pNInz6obpgDQGcFmaJgB")).toBe(DEFAULT_VOICE);
    vi.stubEnv("ELEVENLABS_VOICE_ID", "custom");
    expect(elevenLabsVoice("her-warm")).toBe("custom");
    expect(elevenLabsVoice("him-deep")).toBe(VOICES["him-deep"].elevenLabs);

    vi.stubEnv("CC_CLOUD_TRANSCRIPTION", "on");
    vi.stubEnv("ELEVENLABS_API_KEY", "k");
    const fetcher = vi.fn<(url: string | URL | Request, init?: RequestInit) => Promise<Response>>(async () => new Response(new Uint8Array([1])));
    await synthesize("Hi", "him-warm", fetcher as unknown as typeof fetch);
    expect(String(fetcher.mock.calls[0][0])).toContain(`/text-to-speech/${VOICES["him-warm"].elevenLabs}?`);
  });
});
