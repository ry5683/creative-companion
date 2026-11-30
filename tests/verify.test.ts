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

  it("accepts a supplied date written another way", () => {
    const supplied = ["Date", "Oct 31, 2026", "Aman & Juhi"];
    expect(findUnconfirmed("Married in October. The books read 10.31.26 and 10/31/2026.", supplied)).toEqual([]);
    expect(findUnconfirmed("They met on November 3.", supplied).map((f) => f.phrase)).toEqual(["November", "3"]);
  });

  it("does not flag title-case headings or the first word of a quotation", () => {
    const text = '## Two Books and a Few Keepsakes\n\nBoth were marked "To my boo" and "On our wedding day."\n\n## Everyone on the Steps\n\nA happy portrait.';
    expect(phrases(text)).toEqual([]);
  });

  it("still flags an invented name in the body under a heading", () => {
    expect(phrases("## The Ceremony\n\nThe ceremony was led by Pastor Raymond.")).toEqual(["Pastor Raymond"]);
  });

  it("ignores Markdown symbols and reports each phrase once", () => {
    expect(phrases("## The day\n\nWe met **Priya** early. Later Priya gave a toast.")).toEqual(["Priya"]);
  });
});

describe("showing where a flagged phrase is", () => {
  it("gives the sentence around the phrase, shortened at word boundaries", async () => {
    const { contextOf } = await import("@/lib/verify");
    const text = "First line here.\nA golden evening at Rosewood Barn with Priya. The end.";
    expect(contextOf(text, "Priya")).toEqual({ before: "A golden evening at Rosewood Barn with ", after: "." });
    expect(contextOf(text, "Nowhere")).toBeNull();
    const long = `${"word ".repeat(30)}Priya${" more".repeat(30)}`;
    const shown = contextOf(long, "Priya")!;
    expect(shown.before.startsWith("…")).toBe(true);
    expect(shown.after.endsWith("…")).toBe(true);
    expect(shown.before.length).toBeLessThanOrEqual(61);
  });
});
