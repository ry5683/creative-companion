import { describe, expect, it } from "vitest";
import { findUnconfirmed } from "@/lib/verify";

const known = [
  "Maya and Jordan",
  "Venue",
  "Rosewood Barn, Temecula",
  "Date",
  "October 12, 2026",
  "Florist",
  "Wild Poppy Floral",
  "Jordan cried during the first look and Maya's grandmother danced all night.",
];

const phrases = (text: string) => findUnconfirmed(text, known).map((f) => f.phrase);

describe("findUnconfirmed", () => {
  it("passes text that only uses supplied names and numbers", () => {
    expect(
      phrases(
        "Maya and Jordan were married at Rosewood Barn in Temecula on October 12, 2026. Flowers were by Wild Poppy Floral. Maya's grandmother danced all night.",
      ),
    ).toEqual([]);
  });

  it("flags an invented venue, vendor and person", () => {
    expect(
      phrases("They celebrated at Hillcrest Manor with music from DJ Marco, and Jordan thanked Aunt Linda."),
    ).toEqual(["Hillcrest Manor", "DJ Marco", "Aunt Linda"]);
  });

  it("flags invented numbers and dates but not supplied ones", () => {
    const flags = findUnconfirmed("On October 12 they hosted 150 guests and dinner began at 6:30.", known);
    expect(flags).toEqual([
      { phrase: "150", kind: "number" },
      { phrase: "6:30", kind: "number" },
    ]);
  });

  it("does not flag ordinary words that open a sentence", () => {
    expect(phrases("Golden light filled the room. Everyone laughed. I loved it.")).toEqual([]);
  });

  it("flags an invented name after a sentence-opening word", () => {
    expect(phrases("At Hillcrest Manor the light was soft.")).toEqual(["Hillcrest Manor"]);
  });

  it("keeps a known first name when the surname is invented", () => {
    expect(phrases("Maya Castellanos walked in first.")).toEqual(["Maya Castellanos"]);
  });

  it("ignores Markdown symbols and reports each phrase once", () => {
    expect(phrases("## The day\n\nWe met **Priya** early. Later Priya gave a toast.")).toEqual(["Priya"]);
  });
});
