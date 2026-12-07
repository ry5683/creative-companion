import { describe, expect, it } from "vitest";
import { cleanPlatforms, foldCaption, platformWarnings } from "@/lib/platforms";
import { getSettings, updateSettings } from "@/lib/settings";
import { useTempDataDir } from "./helpers";

const LONG =
  "We started the morning at the lake while the fog was still lifting, then walked the old mill trail with both families before the ceremony under the oaks.";

describe("foldCaption", () => {
  it("cuts Instagram at a word near 125 characters, behind more", () => {
    const { shown, cut } = foldCaption(LONG, "instagram");
    expect(cut).toBe(true);
    expect(shown.length).toBeLessThanOrEqual(125);
    expect(LONG.startsWith(shown)).toBe(true);
    expect(LONG[shown.length]).toBe(" ");
  });

  it("cuts at the platform's line count even when the text is short", () => {
    expect(foldCaption("One\nTwo\nThree", "instagram")).toEqual({ shown: "One\nTwo", cut: true });
    expect(foldCaption("One\nTwo\nThree", "linkedin")).toEqual({ shown: "One\nTwo\nThree", cut: false });
  });

  it("never cuts X or Threads, which show the whole post", () => {
    expect(foldCaption(LONG, "x")).toEqual({ shown: LONG, cut: false });
    expect(foldCaption(LONG, "threads")).toEqual({ shown: LONG, cut: false });
  });

  it("leaves a short caption whole", () => {
    expect(foldCaption("  A quiet morning.  ", "facebook")).toEqual({ shown: "A quiet morning.", cut: false });
  });
});

describe("platformWarnings", () => {
  it("warns when a caption is over the limit", () => {
    expect(platformWarnings("x", "a".repeat(281), 1)[0]).toMatch(/X allows 280 characters .*281/);
    expect(platformWarnings("x", "a".repeat(280), 1)).toEqual([]);
    expect(platformWarnings("threads", "a".repeat(501), 1)[0]).toMatch(/Threads allows 500/);
  });

  it("warns when Bluesky would drop photos (X takes 20 since November 2026)", () => {
    expect(platformWarnings("bluesky", "Hi", 6)).toEqual(["Bluesky shows up to 4 photos, so only the first 4 would go out."]);
    expect(platformWarnings("x", "Hi", 6)).toEqual([]);
    expect(platformWarnings("instagram", "Hi", 6)).toEqual([]);
  });
});

describe("cleanPlatforms", () => {
  it("keeps known platforms in order and falls back to Instagram", () => {
    expect(cleanPlatforms(["x", "instagram", "x", "myspace"])).toEqual(["instagram", "x"]);
    expect(cleanPlatforms([])).toEqual(["instagram"]);
    expect(cleanPlatforms("x")).toEqual(["instagram"]);
  });
});

describe("saved platforms", () => {
  useTempDataDir();

  it("start with Instagram and remember the photographer's choice", async () => {
    expect((await getSettings()).platforms).toEqual(["instagram"]);
    await updateSettings({ platforms: ["linkedin", "instagram", "x"] });
    expect((await getSettings()).platforms).toEqual(["instagram", "x", "linkedin"]);
    expect((await getSettings()).transcription).toBe("auto");
  });

  it("refuses an empty or unknown choice", async () => {
    await expect(updateSettings({ platforms: [] })).rejects.toMatchObject({ status: 400 });
    await expect(updateSettings({ platforms: ["myspace"] })).rejects.toMatchObject({ status: 400 });
    await expect(updateSettings({ platforms: "x" })).rejects.toMatchObject({ status: 400 });
  });
});
