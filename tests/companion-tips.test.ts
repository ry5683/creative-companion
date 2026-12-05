import { beforeEach, describe, expect, it } from "vitest";
import { checkText } from "../src/lib/companion/checks";
import { findWhole } from "../src/components/companion/TipMarks";
import { closeTips, nextTip, notNow, openTip, openTips, pendingCount, resetTips, setTips, shoo, tipState, type Tip } from "../src/lib/companion/tips";

const tip = (id: string, at?: string): Tip => ({ id, title: id, at, actions: [] });
const fixAll = (text: string) => checkText(text).reduce((t, c) => c.fix(t), text);

describe("what he notices in a draft", () => {
  it("finds typos and fixes them, keeping capitals", () => {
    const [typo] = checkText("Definately the best expresso in town.");
    expect(typo.id).toBe("typo:definately");
    expect(typo.mark).toBe("Definately");
    expect(typo.fix("Definately the best")).toBe("Definitely the best");
    expect(fixAll("Definately the best expresso in town.")).toBe("Definitely the best espresso in town.");
  });

  it("catches the same word twice, but leaves 'had had' alone", () => {
    expect(checkText("We went to the the beach.").map((c) => c.id)).toContain("twice:the");
    expect(checkText("We had had enough.").some((c) => c.id.startsWith("twice"))).toBe(false);
  });

  it("tidies spaces, lowercase starts and missing spaces", () => {
    expect(fixAll("Golden hour  ,always. it was lovely.Next week")).toBe("Golden hour, always. It was lovely. Next week");
  });

  it("leaves a web address at the start of a sentence alone", () => {
    expect(checkText("Book at studio.com. it's open.").map((c) => c.id)).toContain("lowercase");
    expect(checkText("studio.com has it.").map((c) => c.id)).not.toContain("lowercase");
  });

  it("keeps one exclamation mark and the first 5 hashtags", () => {
    expect(fixAll("Wow! So good! Again!")).toBe("Wow! So good. Again.");
    expect(fixAll("Love #a #b #c #d #e #f #g")).toBe("Love #a #b #c #d #e");
  });

  it("takes out salesy phrases", () => {
    const text = "New prints are in. Buy now!";
    const sales = checkText(text).find((c) => c.kind === "tone" && c.mark);
    expect(sales?.mark).toBe("Buy now");
    expect(sales?.fix(text)).toBe("New prints are in.");
  });

  it("ignores words that only look like dictionary keys", () => {
    expect(checkText("Constructor and toString are fine.")).toEqual([]);
  });

  it("fixes every spelling of a typo, each with its own capital", () => {
    expect(fixAll("Definately nice, definately worth it.")).toBe("Definitely nice, definitely worth it.");
  });

  it("looks past allowed doubles and web addresses", () => {
    expect(checkText("We had had enough of the the noise.").map((c) => c.id)).toContain("twice:the");
    expect(checkText("studio.com has it. it's open.").map((c) => c.id)).toContain("lowercase");
    expect(fixAll("studio.com has it. it's open.")).toBe("studio.com has it. It's open.");
  });

  it("underlines whole words only", () => {
    expect(findWhole("A significant day. We cant wait.", "cant")).toBe(22);
    expect(findWhole("significant", "cant")).toBe(-1);
  });

  it("says nothing about clean text", () => {
    expect(checkText("Golden hour at the lake. Thank you, Maya.")).toEqual([]);
  });
});

describe("the tips he holds", () => {
  beforeEach(() => resetTips());

  it("opens by itself once for something new, then waits on the badge", () => {
    setTips("draft", [tip("a"), tip("b")], { announce: true });
    expect(openTip()?.tip.id).toBe("a");
    expect(pendingCount()).toBe(2);
    closeTips();
    setTips("draft", [tip("a"), tip("b")], { announce: true });
    expect(openTip()).toBeNull();
    setTips("draft", [tip("a"), tip("b"), tip("c")], { announce: true });
    expect(openTip()?.tip.id).toBe("c");
  });

  it("doesn't open while you're typing, and still counts", () => {
    setTips("draft", [tip("a")], { announce: false });
    expect(openTip()).toBeNull();
    expect(pendingCount()).toBe(1);
    expect(openTips("Still open:")).toBe(true);
    expect(openTip()?.lead).toBe("Still open:");
  });

  it("brings up what was held back while you typed, once you stop", () => {
    setTips("draft", [tip("a")], { announce: false });
    expect(openTip()).toBeNull();
    setTips("draft", [tip("a")], { announce: true });
    expect(openTip()?.tip.id).toBe("a");
  });

  it("keeps the same tip open when one before it is fixed", () => {
    setTips("draft", [tip("a"), tip("b")], { announce: true });
    nextTip();
    const key = openTip()?.key;
    setTips("draft", [tip("b")]);
    expect(openTip()?.tip.id).toBe("b");
    expect(openTip()?.key).toBe(key);
    setTips("draft", [tip("c")], { announce: true });
    expect(openTip()?.tip.id).toBe("c");
    expect(openTip()?.key).not.toBe(key);
    // Fixed while you type: it closes, and the rest wait.
    setTips("draft", [tip("d")], { announce: false });
    expect(openTip()).toBeNull();
    expect(pendingCount()).toBe(1);
  });

  it("pages through, and Not now keeps one quiet", () => {
    setTips("draft", [tip("a"), tip("b")], { announce: true });
    nextTip();
    expect(openTip()?.tip.id).toBe("b");
    notNow("draft", "b");
    expect(openTip()?.tip.id).toBe("a");
    setTips("draft", [tip("a"), tip("b")]);
    expect(tipState().lists.draft.map((t) => t.id)).toEqual(["a"]);
  });

  it("Shoo quiets the whole draft", () => {
    setTips("draft", [tip("a")], { announce: true });
    shoo("draft");
    expect(openTip()).toBeNull();
    setTips("draft", [tip("z")], { announce: true });
    expect(pendingCount()).toBe(0);
  });

  it("closes when the finding is fixed", () => {
    setTips("draft", [tip("a")], { announce: true });
    setTips("draft", []);
    expect(openTip()).toBeNull();
    expect(pendingCount()).toBe(0);
  });
});

describe("fixes leave clean text", () => {
  it("takes a salesy sentence out with its punctuation", () => {
    const fix = (t: string) => checkText(t).find((c) => c.id.startsWith("salesy"))!.fix(t);
    expect(fix("Buy now! New prints are here.")).toBe("New prints are here.");
    expect(fix("New prints are in. Buy now!")).toBe("New prints are in.");
  });

  it("counts and trims hashtags in any script", () => {
    expect(fixAll("Love #a #b #c #d #e #café")).toBe("Love #a #b #c #d #e");
    expect(checkText("#東京 #a #b #c #d #e").map((c) => c.id)).toContain("hashtags");
  });
});

describe("Fix all and the approve warning", () => {
  beforeEach(() => resetTips());

  it("fixes everything, checking again after each fix", async () => {
    const { fixEverything } = await import("../src/lib/companion/checks");
    const result = fixEverything("Definately the the best expresso!!! Buy now! #a #b #c #d #e #f");
    expect(result.text).toBe("Definitely the best espresso! #a #b #c #d #e");
    expect(result.fixed.map((c) => c.id)).toContain("typo:definately");
  });

  it("keeps going until nothing is left, however long the draft", async () => {
    const { fixEverything } = await import("../src/lib/companion/checks");
    const text = "The the view. ".repeat(25) + "Wonderful!!!";
    const result = fixEverything(text);
    expect(result.text).not.toMatch(/the the|!!/i);
  });

  it("leaves alone what you said Not now to", async () => {
    const { fixEverything } = await import("../src/lib/companion/checks");
    const result = fixEverything("Definately an expresso.", (c) => c.id !== "typo:expresso");
    expect(result.text).toBe("Definitely an expresso.");
  });

  it("offers Fix all for two or more, and drops it as you pass on them", async () => {
    const { isQuieted } = await import("../src/lib/companion/tips");
    let ran = 0;
    setTips("draft:a", [tip("one"), tip("two"), tip("three")], { fixAll: { count: 3, run: () => ran++ } });
    expect(tipState().fixAll["draft:a"]?.count).toBe(3);
    notNow("draft:a", "one");
    expect(isQuieted("draft:a", "one")).toBe(true);
    expect(tipState().fixAll["draft:a"]?.count).toBe(2);
    notNow("draft:a", "two");
    expect(tipState().fixAll["draft:a"]).toBeUndefined();
    setTips("draft:b", [tip("x")], { fixAll: { count: 1, run: () => ran++ } });
    expect(tipState().fixAll["draft:b"]).toBeUndefined();
    tipState().fixAll["draft:a"]?.run();
    expect(ran).toBe(0);
  });

  it("stops an approval once when a typo is left", async () => {
    const { holdApproval, resetWarnings, warnTipSource } = await import("../src/components/companion/useDraftTips");
    resetWarnings();
    // Only the selector string is built here; no page to query.
    (globalThis as { CSS?: { escape: (s: string) => string } }).CSS ??= { escape: (s: string) => JSON.stringify(s) };
    const project = {
      id: "p1",
      carousel: { postCaption: "Definately golden.", slides: [], approved: false },
    } as unknown as import("../src/lib/types").Project;
    let approved = 0;
    const edits: unknown[] = [];
    const latest = { current: project };
    const edit = (patch: unknown) => void edits.push(patch);
    expect(holdApproval(project, "carousel", edit, () => approved++, latest)).toBe(true);
    const warning = openTip();
    expect(warning?.source).toBe(warnTipSource("p1"));
    expect(warning?.tip.title).toMatch(/still a typo/);
    // Approve anyway goes through.
    warning?.tip.actions.find((a) => a.label === "Approve anyway")?.run();
    expect(approved).toBe(1);
    // Only once per draft, and going ahead clears the warning.
    setTips(warnTipSource("p1"), warning ? [warning.tip] : []);
    expect(holdApproval(project, "carousel", edit, () => approved++, latest)).toBe(false);
    expect(tipState().lists[warnTipSource("p1")]).toBeUndefined();
    // A new visit warns again, even over a tip that's already open.
    const { forgetWarnings } = await import("../src/components/companion/useDraftTips");
    forgetWarnings("p1");
    setTips("draft:p1", [tip("other")], { announce: true });
    expect(holdApproval(project, "carousel", edit, () => approved++, latest)).toBe(true);
    expect(openTip()?.source).toBe(warnTipSource("p1"));
    expect(warning?.tip.actions.find((a) => a.label === "Approve anyway")?.notFix).toBe(true);
    // No typo, no warning.
    const clean = { id: "p2", carousel: { postCaption: "All good.", slides: [], approved: false } } as unknown as import("../src/lib/types").Project;
    expect(holdApproval(clean, "carousel", edit, () => approved++, { current: clean })).toBe(false);
  });
});

describe("everything he reads before approving", () => {
  it("reads the blog title and slide captions too, and saves each fix in its place", async () => {
    const { draftText } = await import("../src/components/companion/useDraftTips");
    const blog = { id: "b", blog: { title: "Definately golden", body: "A clean body." } } as unknown as import("../src/lib/types").Project;
    const draft = draftText(blog, "blog")!;
    expect(checkText(draft.text).map((c) => c.id)).toContain("typo:definately");
    let saved: unknown = null;
    draft.save(fixAll(draft.text), (patch) => (saved = patch));
    expect(saved).toEqual({ blog: { body: "A clean body.", title: "Definitely golden" } });

    const post = {
      id: "c",
      carousel: { postCaption: "Line one.\nLine two.", slides: [{ photoId: "x", caption: "Best expresso" }] },
    } as unknown as import("../src/lib/types").Project;
    const carousel = draftText(post, "carousel")!;
    carousel.save(fixAll(carousel.text), (patch) => (saved = patch));
    expect(saved).toEqual({ carousel: { postCaption: "Line one.\nLine two.", slides: [{ photoId: "x", caption: "Best espresso" }] } });
  });
});

describe("each field on its own", () => {
  it("treats each field's start as a sentence start and keeps fields apart when fixing", async () => {
    const { checkParts, fixEverything, PART_JOIN } = await import("../src/lib/companion/checks");
    const text = ["Buy now!", "it was lovely.", "Buy now!"].join(PART_JOIN);
    expect(checkParts(text).map((c) => c.id)).toEqual(expect.arrayContaining(["lowercase", "salesy:buy now"]));
    const fixed = fixEverything(text).text.split(PART_JOIN);
    expect(fixed).toHaveLength(3);
    expect(fixed[1]).toBe("It was lovely.");
    expect(fixed[0]).not.toContain("!");
  });
});

describe("a reel's script lines", () => {
  it("lets the hook and script start lowercase but still checks the caption's sentences", async () => {
    const { draftText } = await import("../src/components/companion/useDraftTips");
    const { checkParts, fixEverything, PART_JOIN } = await import("../src/lib/companion/checks");
    const reel = {
      id: "r",
      reel: { caption: "Fine caption.", hook: "golden hour", shots: [{ photoId: "x", text: "wait for it", voiceover: "so calm here" }] },
    } as unknown as import("../src/lib/types").Project;
    const draft = draftText(reel, "reel")!;
    expect(checkParts(draft.text, draft.options).map((c) => c.id)).not.toContain("lowercase");
    expect(fixEverything(draft.text, () => true, draft.options).text).toBe(draft.text);

    const lower = draftText({ ...reel, reel: { ...reel.reel!, caption: "it was calm." } }, "reel")!;
    expect(fixEverything(lower.text, () => true, lower.options).text.split(PART_JOIN)).toEqual(["It was calm.", "golden hour", "wait for it", "so calm here"]);
  });
});

describe("he reads the TikTok script", () => {
  it("checks the caption, hook and every beat, and fixes each in its place", async () => {
    const { draftText } = await import("../src/components/companion/useDraftTips");
    const project = {
      id: "r",
      reel: {
        hook: "The the fog lifted",
        caption: "Ana and Theo.\nSecond line.",
        shots: [
          { photoId: null, seconds: 2, text: "Best expresso", voiceover: "" },
          { photoId: null, seconds: 2, text: "", voiceover: "We definately cried." },
        ],
      },
    } as unknown as import("../src/lib/types").Project;
    const draft = draftText(project, "reel")!;
    const ids = checkText(draft.text).map((c) => c.id);
    expect(ids).toEqual(expect.arrayContaining(["typo:expresso", "typo:definately", "twice:the"]));
    let saved: { caption: string; hook: string; shots: { text: string; voiceover: string }[] } | null = null;
    draft.save(fixAll(draft.text), (patch) => (saved = patch.reel as typeof saved));
    expect(saved!.caption).toBe("Ana and Theo.\nSecond line.");
    expect(saved!.hook).toBe("The fog lifted");
    expect(saved!.shots.map((s) => [s.text, s.voiceover])).toEqual([
      ["Best espresso", ""],
      ["", "We definitely cried."],
    ]);
  });
});
