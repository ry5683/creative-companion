import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanAccess, DEFAULT_ACCESS } from "@/lib/access";
import { elevenLabsVoice, speechVoice, synthesize } from "@/lib/speech";
import { browserPitch, browserRate, DEFAULT_VOICE, pickBrowserVoice, sampleLine, switchGroup, voiceColor, voiceForPronoun, VOICES, voicesOf, type VoiceInfo } from "@/lib/voices";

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

  it("offer 10 female, 10 male and some playful voices, and switching keeps the same spot", () => {
    expect(voicesOf("her")).toHaveLength(10);
    expect(voicesOf("him")).toHaveLength(10);
    expect(voicesOf("fun").length).toBeGreaterThanOrEqual(6);
    // The voices people may already have saved keep their names.
    for (const k of ["her-warm", "her-bright", "her-british", "him-warm", "him-deep", "him-british"]) expect(k in VOICES).toBe(true);
    expect(switchGroup("her-british", "him")).toBe("him-british");
    expect(switchGroup("him-deep", "her")).toBe("her-bright");
    expect(switchGroup("him-warm", "him")).toBe("him-warm");
    // Playful has fewer voices: past its end you land on its first.
    expect(switchGroup("him-aussie", "fun")).toBe(voicesOf("fun")[0]);
    // One fixed line per kind, the same for everyone, so the server can keep each sample.
    expect(sampleLine("fun-pixel")).toMatch(/little helper/);
    expect(sampleLine("him-warm")).toBe(sampleLine("her-crisp"));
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
    // Playful voices fall back on the kind of voice they're built on.
    expect(pickBrowserVoice(apple, "fun-chip").voice?.name).toBe("Aaron");
    expect(pickBrowserVoice(apple, "fun-pixel").voice?.name).toBe("Samantha");
    // Australian voices look for an Australian browser voice first.
    expect(pickBrowserVoice([...apple, { name: "Karen", lang: "en-AU" }], "her-aussie").voice?.name).toBe("Karen");
  });

  it("give every card its own sound in the browser too, even on a device with few voices", () => {
    const mac = [...apple, { name: "Ava (Premium)", lang: "en-US" }, { name: "Allison", lang: "en-US" }, { name: "Tom", lang: "en-US" }];
    for (const group of ["her", "him", "fun"] as const) {
      const sounds = voicesOf(group).map((k) => {
        const { voice, matched } = pickBrowserVoice(mac, k);
        return `${voice?.name} ${browserPitch(k, matched)} ${browserRate(k)}`;
      });
      expect(new Set(sounds).size).toBe(sounds.length);
    }
    // Neighbors take different voices when the device has more than one that fits.
    expect(pickBrowserVoice(mac, "her-warm").voice?.name).not.toBe(pickBrowserVoice(mac, "her-bright").voice?.name);
  });

  it("shift the pitch when the device has no voice of the kind picked", () => {
    const onlyOne = [{ name: "English United States", lang: "en_US" }];
    const pick = pickBrowserVoice(onlyOne, "him-deep");
    expect(pick).toEqual({ voice: onlyOne[0], matched: false });
    expect(browserPitch("him-deep", pick.matched)).toBeLessThan(1);
    expect(browserPitch("her-warm", false)).toBeGreaterThan(1);
    expect(browserPitch("him-warm", true)).toBe(1);
    // Playful voices go higher or lower in the browser too, within what browsers take.
    // The little robot helpers are small and quick in the browser too, within what browsers take.
    for (const k of voicesOf("fun")) {
      expect(browserPitch(k, true)).toBeGreaterThan(1.5);
      expect(browserPitch(k, false)).toBeLessThanOrEqual(2);
      expect(browserRate(k)).toBeGreaterThan(browserRate("her-warm"));
    }
    expect(pickBrowserVoice([], "her-warm").voice).toBeNull();
  });

  it("send ElevenLabs only voices from the list, with the env override for the usual one only", async () => {
    expect(speechVoice("him-british")).toBe("him-british");
    expect(speechVoice("pNInz6obpgDQGcFmaJgB")).toBe(DEFAULT_VOICE);
    vi.stubEnv("ELEVENLABS_VOICE_ID", "customVoiceId123");
    expect(elevenLabsVoice("her-warm")).toBe("customVoiceId123");
    expect(elevenLabsVoice("him-deep")).toBe(VOICES["him-deep"].elevenLabs);
    // Any one voice can be swapped on its own; something that isn't a voice id is ignored.
    vi.stubEnv("ELEVENLABS_VOICE_FUN_PIXEL", "giantVoiceId4567890");
    vi.stubEnv("ELEVENLABS_VOICE_HIM_DEEP", "../../v1/user");
    expect(elevenLabsVoice("fun-pixel")).toBe("giantVoiceId4567890");
    expect(elevenLabsVoice("him-deep")).toBe(VOICES["him-deep"].elevenLabs);

    vi.stubEnv("CC_CLOUD_TRANSCRIPTION", "on");
    vi.stubEnv("ELEVENLABS_API_KEY", "k");
    const fetcher = vi.fn<(url: string | URL | Request, init?: RequestInit) => Promise<Response>>(async () => new Response(new Uint8Array([1])));
    await synthesize("Hi", "him-warm", fetcher as unknown as typeof fetch);
    expect(String(fetcher.mock.calls[0][0])).toContain(`/text-to-speech/${VOICES["him-warm"].elevenLabs}?`);
  });

  it("list each voice well: a label and note to show, an ElevenLabs id, a tone that stays listenable", () => {
    const labels = new Set<string>();
    for (const [key, info] of Object.entries(VOICES) as [string, VoiceInfo][]) {
      expect(key.startsWith(`${info.group}-`)).toBe(true);
      expect(info.elevenLabs).toMatch(/^[A-Za-z0-9]{20}$/);
      expect(info.label.length).toBeGreaterThan(0);
      expect(info.note.length).toBeGreaterThan(0);
      expect(info.tone).toBeGreaterThanOrEqual(1);
      expect(info.tone).toBeLessThanOrEqual(1.4);
      expect(info.robot).toBeGreaterThanOrEqual(0);
      expect(info.robot).toBeLessThanOrEqual(1);
      // Only the little robots are played smaller or shimmer.
      if (info.group !== "fun") expect([info.tone, info.robot]).toEqual([1, 0]);
      labels.add(`${info.group} ${info.label}`);
    }
    // No two cards in a group share a name.
    expect(labels.size).toBe(Object.keys(VOICES).length);
    // Female and male voices are each a different voice.
    const plain = [...voicesOf("her"), ...voicesOf("him")].map((k) => VOICES[k].elevenLabs);
    expect(new Set(plain).size).toBe(plain.length);
  });

  it("give neighbors their own color, and follow he or she with a matching voice", () => {
    for (const group of ["her", "him", "fun"] as const) {
      const list = voicesOf(group);
      list.forEach((k, i) => i && expect(voiceColor(k)).not.toBe(voiceColor(list[i - 1])));
    }
    expect(voiceForPronoun("her-british", "he")).toBe("him-british");
    expect(voiceForPronoun("him-deep", "she")).toBe("her-bright");
    expect(voiceForPronoun("him-deep", "they")).toBe("him-deep");
    expect(voiceForPronoun("fun-bolt", "she")).toBe("fun-bolt");
    // Whoever had one of the old playful voices gets a little robot helper.
    expect(cleanAccess({ voice: "fun-giant" }).voice).toBe("fun-pixel");
  });
});
