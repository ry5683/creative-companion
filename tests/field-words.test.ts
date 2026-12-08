import { describe, expect, it } from "vitest";
import { spliceWords } from "@/lib/fieldWords";

describe("spoken words into a text box", () => {
  it("goes in at the cursor, with spaces only where words would touch", () => {
    expect(spliceWords("Golden hour at", 14, 14, "the lake")).toEqual({ value: "Golden hour at the lake", caret: 23 });
    expect(spliceWords("Golden  lake", 7, 7, "hour at the")).toEqual({ value: "Golden hour at the lake", caret: 18 });
    expect(spliceWords("", 0, 0, "  Hello there ")).toEqual({ value: "Hello there", caret: 11 });
  });

  it("replaces what's selected", () => {
    expect(spliceWords("A rainy day", 2, 7, "sunny")).toEqual({ value: "A sunny day", caret: 7 });
  });

  it("keeps a one-line box on one line, and a note's lines as said", () => {
    expect(spliceWords("", 0, 0, "first\nsecond").value).toBe("first second");
    expect(spliceWords("", 0, 0, "first\nsecond", { multiline: true }).value).toBe("first\nsecond");
  });

  it("takes only what fits a length limit, and nothing for silence", () => {
    expect(spliceWords("abc", 3, 3, "defgh", { maxLength: 6 })).toEqual({ value: "abc de", caret: 6 });
    expect(spliceWords("abc", 1, 1, "   ")).toEqual({ value: "abc", caret: 1 });
  });

  it("copes with a cursor past the end", () => {
    expect(spliceWords("hi", 99, 99, "there").value).toBe("hi there");
  });
});
