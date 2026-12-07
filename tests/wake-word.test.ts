import { describe, expect, it } from "vitest";
import { parseWakeWord } from "@/lib/wakeWord";

describe("wake word parsing", () => {
  it("ignores speech without Hey Companion when sleeping", () => {
    expect(parseWakeWord("open settings", 0, 1000)).toEqual({
      matched: false,
      command: "",
      bare: false,
      sleep: false,
    });
  });

  it("recognizes bare Hey Companion to open the listening window", () => {
    expect(parseWakeWord("Hey Companion", 0, 1000)).toEqual({
      matched: true,
      command: "",
      bare: true,
      sleep: false,
    });
    expect(parseWakeWord("Hey, companion!", 0, 1000)).toEqual({
      matched: true,
      command: "",
      bare: true,
      sleep: false,
    });
  });

  it("extracts inline commands after Hey Companion", () => {
    expect(parseWakeWord("Hey Companion, go to new shoot", 0, 1000)).toEqual({
      matched: true,
      command: "go to new shoot",
      bare: false,
      sleep: false,
    });
  });

  it("accepts follow-up commands while the wake window is active", () => {
    expect(parseWakeWord("approve the caption", 5000, 3000)).toEqual({
      matched: true,
      command: "approve the caption",
      bare: false,
      sleep: false,
    });
  });

  it("detects sleep/mute commands", () => {
    expect(parseWakeWord("Hey Companion stop listening", 0, 1000).sleep).toBe(true);
    expect(parseWakeWord("hands free off", 5000, 3000).sleep).toBe(true);
  });
});
