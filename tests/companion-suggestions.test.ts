import { beforeEach, describe, expect, it } from "vitest";
import { checkText, familyOf, fixEverything, undoChange } from "../src/lib/companion/checks";
import { entriesFor, isMuted, logSuggestion, resetSuggestions, SESSION, setMuted, updateEntry } from "../src/lib/companion/suggestions";
import { isQuieted, notNow, quiet, resetTips, setTips, shoo, unquiet, type Tip } from "../src/lib/companion/tips";

describe("the suggestions log", () => {
  beforeEach(() => {
    resetSuggestions();
    resetTips();
  });

  it("keeps one line per suggestion, updated as it goes", () => {
    const [typo] = checkText("Best expresso.");
    logSuggestion("p", "carousel", typo, "shown");
    logSuggestion("p", "carousel", typo, "shown");
    expect(entriesFor("p")).toHaveLength(1);
    const entry = logSuggestion("p", "carousel", typo, "applied", { before: "Best expresso.", after: "Best espresso." });
    expect(entriesFor("p")).toHaveLength(1);
    expect(entry).toMatchObject({ out: "applied", fam: "typo", sess: SESSION, before: "Best expresso." });
    updateEntry("p", entry.k, { out: "undone" });
    expect(entriesFor("p")[0].out).toBe("undone");
    expect(entriesFor("other")).toHaveLength(0);
  });

  it("turns a whole family off and on", () => {
    expect(familyOf("typo:expresso")).toBe("typo");
    setMuted("typo", true);
    expect(isMuted("typo")).toBe(true);
    setMuted("typo", false);
    expect(isMuted("typo")).toBe(false);
  });

  it("hears Not now and Shoo from the tips", () => {
    const heard: string[] = [];
    const tip = (id: string): Tip => ({ id, title: id, actions: [], onQuiet: (how) => heard.push(`${id}:${how}`) });
    setTips("s", [tip("a"), tip("b"), tip("c")]);
    notNow("s", "a");
    shoo("s");
    expect(heard).toEqual(["a:notnow", "b:shooed", "c:shooed"]);
  });

  it("quiets and unquiets one tip", () => {
    quiet("s", "x");
    expect(isQuieted("s", "x")).toBe(true);
    unquiet("s", "x");
    expect(isQuieted("s", "x")).toBe(false);
  });
});

describe("undoing one change", () => {
  it("restores the text when nothing else changed", () => {
    expect(undoChange("Best espresso.", "Best expresso.", "Best espresso.")).toBe("Best expresso.");
  });

  it("swaps just that part back after other edits", () => {
    const before = "We went to the the beach at golden hour.";
    const after = "We went to the beach at golden hour.";
    const edited = "Hello! We went to the beach at golden hour. So lovely.";
    expect(undoChange(edited, before, after)).toBe("Hello! We went to the the beach at golden hour. So lovely.");
  });

  it("gives up when the change is gone", () => {
    expect(undoChange("Something else entirely.", "Best expresso cart.", "Best espresso cart.")).toBeNull();
  });

  it("undoes one step of Fix all and keeps the rest", () => {
    const { text, steps } = fixEverything("Definately an expresso.");
    expect(text).toBe("Definitely an espresso.");
    const first = steps.find((s) => s.check.id === "typo:definately")!;
    expect(undoChange(text, first.before, first.after)).toBe("Definately an espresso.");
  });
});

describe("undo, as Copilot's examples", () => {
  it("undoes each place a word was fixed, keeping edits between them", () => {
    const before = "Best expresso by the expresso cart.";
    const after = "Best espresso by the espresso cart.";
    expect(undoChange("Best espresso beside the espresso cart.", before, after)).toBe("Best expresso beside the expresso cart.");
  });

  it("refuses when the words around a removal were edited", () => {
    expect(undoChange("We saw a sunrise. Loved the sunset.", "We saw the the sunrise. Loved the sunset.", "We saw the sunrise. Loved the sunset.")).toBeNull();
  });

  it("never changes a different word", () => {
    expect(undoChange("We serve espressos.", "Best expresso.", "Best espresso.")).toBeNull();
  });

  it("leaves the same word alone when it turns up somewhere new", () => {
    expect(undoChange("Best coffee. We like espresso.", "Best expresso. We like tea.", "Best espresso. We like tea.")).toBeNull();
    expect(undoChange("We love Espresso a lot.", "Expresso is great.", "Espresso is great.")).toBeNull();
    expect(undoChange("Best espresso. We like coffee now.", "Best expresso. We like tea.", "Best espresso. We like tea.")).toBe("Best expresso. We like coffee now.");
  });

  it("refuses when the fixed word was edited away and the same words written elsewhere", () => {
    expect(undoChange("A hot coffee. We also like hot espresso.", "A hot expresso. We also like espresso.", "A hot espresso. We also like espresso.")).toBeNull();
  });

  it("logs a finding that comes back as a new line", () => {
    const [twice] = checkText("the the beach and the the sea");
    logSuggestion("q", "carousel", twice, "applied", { before: "x", after: "y" });
    logSuggestion("q", "carousel", twice, "shown");
    expect(entriesFor("q").map((e) => e.out).sort()).toEqual(["applied", "shown"]);
  });
});

describe("two tabs", () => {
  it("keeps what another tab logged or turned off", async () => {
    const store = new Map<string, string>();
    const ls = { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v) };
    (globalThis as { localStorage?: unknown }).localStorage = ls;
    try {
      const s = await import("../src/lib/companion/suggestions");
      s.resetSuggestions();
      s.logSuggestion("tabs", "blog", { id: "typo:a", say: "a", text: "a" }, "shown");
      // The other tab writes its own entry and a mute.
      const other = JSON.parse(store.get("cc-sglog")!);
      other.tabs.push({ ...other.tabs[0], k: "other", id: "typo:b" });
      store.set("cc-sglog", JSON.stringify(other));
      store.set("cc-sg-mute", JSON.stringify({ salesy: 1 }));
      s.logSuggestion("tabs", "blog", { id: "typo:c", say: "c", text: "c" }, "shown");
      expect(s.entriesFor("tabs").map((e) => e.id).sort()).toEqual(["typo:a", "typo:b", "typo:c"]);
      s.setMuted("typo", true);
      expect(s.mutedFamilies().sort()).toEqual(["salesy", "typo"]);
    } finally {
      delete (globalThis as { localStorage?: unknown }).localStorage;
    }
  });
});
