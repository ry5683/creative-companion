import { describe, expect, it } from "vitest";
import { cleanLook, forThem, hasLashes } from "@/lib/look";
import { eyesSvg } from "@/lib/companion/eyes";

/** He, she or they for the companion (Settings > Companion, setup). */

describe("companion he, she or they", () => {
  it("turns the app's sentences about him round, keeping capitals and curly apostrophes", () => {
    const line = "Tap him any time for his tips. When he spots something, he flies over to tell you himself. He’s just as helpful.";
    expect(forThem(line, "he")).toBe(line);
    expect(forThem(line, "she")).toBe("Tap her any time for her tips. When she spots something, she flies over to tell you herself. She’s just as helpful.");
    expect(forThem(line, "they")).toBe("Tap them any time for their tips. When they spot something, they fly over to tell you themselves. They’re just as helpful.");
    expect(forThem("He has lashes, he is here, he always comes back and he watches.", "they")).toBe("They have lashes, they are here, they always come back and they watch.");
    // Words that only contain the letters are left alone.
    expect(forThem("The theme helps where hems are", "she")).toBe("The theme helps where hems are");
  });

  it("keeps he as it was, and only she, or they with lashes picked, have lashes", () => {
    expect(cleanLook({}).pronoun).toBe("he");
    expect(cleanLook({ pronoun: "it" }).pronoun).toBe("he");
    expect(cleanLook({ pronoun: "they", eyeStyle: "lashes" })).toMatchObject({ pronoun: "they", eyeStyle: "lashes" });
    expect(hasLashes({ pronoun: "he", eyeStyle: "lashes" })).toBe(false);
    expect(hasLashes({ pronoun: "she", eyeStyle: "simple" })).toBe(true);
    expect(hasLashes({ pronoun: "they", eyeStyle: "simple" })).toBe(false);
    expect(hasLashes({ pronoun: "they", eyeStyle: "lashes" })).toBe(true);
  });

  it("draws lashes on top of the usual eyes, never on hearts", () => {
    const plain = eyesSvg("open", 50, 50, 8, 52, "#111");
    const lashed = eyesSvg("open", 50, 50, 8, 52, "#111", 1, 0, true);
    expect(lashed.startsWith(plain)).toBe(true);
    expect(lashed.length).toBeGreaterThan(plain.length);
    expect(eyesSvg("closed", 50, 50, 8, 52, "#111", 1, 0, true)).not.toBe(eyesSvg("closed", 50, 50, 8, 52, "#111"));
    expect(eyesSvg("love", 50, 50, 8, 52, "#111", 1, 0, true)).toBe(eyesSvg("love", 50, 50, 8, 52, "#111"));
  });
});
