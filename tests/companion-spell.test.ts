import { readFileSync } from "node:fs";
import { beforeAll, describe, expect, it } from "vitest";
import { checkParts, checkText, fixEverything, PART_JOIN, trimToFit, type CheckContext } from "../src/lib/companion/checks";
import { distance, isBritishFor, makeSpeller, type Speller } from "../src/lib/companion/spell";

let speller: Speller;
beforeAll(() => {
  speller = makeSpeller(readFileSync("public/dictionaries/en-US.aff"), readFileSync("public/dictionaries/en-US.dic"));
});
const ctx = (extra: Partial<CheckContext> = {}): CheckContext => ({ speller, ...extra });
const ids = (text: string, extra: Partial<CheckContext> = {}) => checkText(text, {}, ctx(extra)).map((c) => c.id);
const fixAll = (text: string, extra: Partial<CheckContext> = {}, options = {}) => fixEverything(text, () => true, options, ctx(extra)).text;

describe("the spell checker", () => {
  it("knows everyday and photo words, and ways of making words", () => {
    for (const w of ["espresso", "bokeh", "headshots", "influencer", "reshoot", "vibey", "goldenhour", "photographer's", "didn't", "swipeable", "café"]) {
      expect(speller.known(w), w).toBe(true);
    }
  });

  it("doesn't let common misspellings through as made-up words", () => {
    for (const w of ["realy", "finaly", "suprise", "wierd", "portrat"]) expect(speller.known(w), w).toBe(false);
  });

  it("only corrects when it's sure", () => {
    expect(speller.suggest("portrat")).toBe("portrait");
    expect(speller.suggest("bougainvilleaa")).not.toBe("");
    expect(distance("teh", "the")).toBe(1);
  });

  it("flags unknown words with a correction and offers to learn them", () => {
    const [c] = checkText("The portrat session ran long.", {}, ctx());
    expect(c.id).toBe("spell:portrat");
    expect(c.word).toBe("portrat");
    expect(c.fix("The portrat session")).toBe("The portrait session");
  });

  it("leaves names, brands, hashtags, handles, links and your words alone", () => {
    const text = "Priya shot it on Lightroom with iPhone. #portrat @portrat studio-portrat.com/portrat";
    expect(ids(text).filter((i) => i.startsWith("spell"))).toEqual([]);
    expect(ids("A portrat session.", { known: new Set(["portrat"]) })).not.toContain("spell:portrat");
  });

  it("says when a spelling is British", () => {
    const [c] = checkText("The colour was perfect.", {}, ctx());
    expect(c.id).toBe("american:colour");
    expect(c.word).toBeUndefined();
    expect(c.fix("The colour was perfect.")).toBe("The color was perfect.");
    expect(isBritishFor("organise", "organize")).toBe(true);
  });

  it("without the dictionary, still catches the common typos", () => {
    expect(checkText("Definately a portrat.").map((c) => c.id)).toEqual(["typo:definately"]);
  });
});

describe("grammar and punctuation", () => {
  it("fixes slips with one right answer", () => {
    expect(fixAll("I could of stayed longer. Your welcome to come by.")).toBe("I could have stayed longer. You're welcome to come by.");
    expect(fixAll("It was better then last year, and it's own thing.")).toBe("It was better than last year, and its own thing.");
    expect(fixAll("Here's a sneak peak.")).toBe("Here's a sneak peek.");
  });

  it("picks a or an by sound", () => {
    expect(fixAll("It was a amazing day and an beautiful light.")).toBe("It was an amazing day and a beautiful light.");
    for (const ok of ["an hour", "a unique light", "a one-off", "an honest shot", "a European trip", "Plan A is fine.", "a user"]) {
      expect(ids(ok).filter((i) => i.startsWith("grammar")), ok).toEqual([]);
    }
  });

  it("capitalizes a lone i, but not i.e. or script lines", () => {
    expect(fixAll("Honestly i loved it, and i'm still smiling.")).toBe("Honestly I loved it, and I'm still smiling.");
    expect(ids("Small prints, i.e. 5x7.")).not.toContain("grammar:i");
    expect(checkText("i loved it", { script: true }, ctx()).map((c) => c.id)).not.toContain("grammar:i");
  });

  it("tidies doubled punctuation but keeps an ellipsis", () => {
    expect(fixAll("Wait.. what?? Coffee,, then ( prints ).")).toBe("Wait. What? Coffee, then (prints).");
    expect(ids("And then...")).not.toContain("punct");
  });
});

describe("style", () => {
  it("drops a throat-clearing opening", () => {
    const c = checkText("So, we finally shot the cafe.", {}, ctx()).find((x) => x.id === "opener");
    expect(c?.button).toBe("Drop “So”");
    expect(c?.fix("So, we finally shot the cafe.")).toBe("We finally shot the cafe.");
    expect(ids("So much light today.")).not.toContain("opener");
  });

  it("tightens wordy phrases", () => {
    expect(fixAll("We came early in order to catch a very unique light.")).toBe("We came early to catch a unique light.");
  });

  it("removes repeated and follow-for-follow hashtags", () => {
    expect(fixAll("Morning light #coffee #latte #Coffee")).toBe("Morning light #coffee #latte");
    expect(fixAll("Morning light #coffee #like4like")).toBe("Morning light #coffee");
  });

  it("trims a post to fit the strictest platform", () => {
    const long = `${"Fog lifted over the harbor and the boats came in. ".repeat(6)}#harbor #fog`;
    const found = checkText(long, { post: true }, ctx({ limit: { name: "X", chars: 280 } })).find((c) => c.id === "too-long:x");
    expect(found).toBeTruthy();
    const fixed = found!.fix(long);
    expect([...fixed].length).toBeLessThanOrEqual(280);
    expect(fixed.endsWith("came in.")).toBe(true);
    expect(checkText(long, {}, ctx({ limit: { name: "X", chars: 280 } })).some((c) => c.id.startsWith("too-long"))).toBe(false);
    expect(trimToFit("short", 280)).toBe("short");
    expect([...trimToFit("word ".repeat(100), 50)].length).toBeLessThanOrEqual(50);
  });

  it("checks each field of a draft with the dictionary and fixes across fields", () => {
    const text = ["A portrat of the harbor.", "Another portrat, at dawn."].join(PART_JOIN);
    const found = checkParts(text, {}, ctx());
    expect(found.filter((c) => c.id === "spell:portrat")).toHaveLength(1);
    expect(found[0].fix(text)).toBe(["A portrait of the harbor.", "Another portrait, at dawn."].join(PART_JOIN));
  });

  it("finds nothing in clean writing", () => {
    const clean =
      "Golden hour at the harbor with Priya and Sam. We walked the docks for an hour, chased the light, and ended with lattes at a little cafe. Prints are up at studio.com this week. #harbor #portraits";
    expect(ids(clean)).toEqual([]);
  });
});

describe("what he reads a draft with", () => {
  it("knows the shoot's names and the strictest platform", async () => {
    const { notePlatforms, readContext, shootWords } = await import("../src/lib/companion/readContext");
    const project = { name: "Lechón at Tita's", details: [{ value: "Barangay Hall" }], namedPeople: { a: ["Priya"] } } as never;
    expect(shootWords(project)).toEqual(expect.arrayContaining(["lechón", "tita's", "barangay", "priya"]));
    notePlatforms(["instagram", "bluesky", "threads"]);
    expect(readContext(project).limit).toEqual({ name: "Bluesky", chars: 300 });
    expect(readContext(project).known?.has("barangay")).toBe(true);
    const text = "Lunch at the barangay hall.";
    expect(checkText(text, {}, { speller, known: readContext(project).known }).map((c) => c.id)).toEqual([]);
  });
});
