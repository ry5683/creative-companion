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
