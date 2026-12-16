import { describe, expect, it } from "vitest";
import { alsoWaiting, bodyParts, bodyWith, captionCut, clock, hisAnswer, hisState, newLookFor, shootForHome, shotAt, storyLine, waitingWords, withSeconds } from "@/lib/newHome";
import type { Project, ProjectSummary, ReelShot } from "@/lib/types";

const shoot = (id: string, stage: ProjectSummary["stage"], extra: Partial<ProjectSummary> = {}): ProjectSummary => ({
  id,
  name: id,
  updatedAt: "2026-12-13T00:00:00.000Z",
  photoCount: 4,
  creatorId: "studio",
  stage,
  draftCount: 0,
  ...extra,
});

const beat = (seconds: number): ReelShot => ({ photoId: "p", seconds, text: "", voiceover: "" });

describe("which shoot Home opens on", () => {
  const list = [shoot("done", "done"), shoot("waiting", "drafts"), shoot("older", "drafts")];

  it("opens the first shoot that waits on you", () => {
    expect(shootForHome(list)?.id).toBe("waiting");
  });

  it("opens the one asked for, even when it is signed", () => {
    expect(shootForHome(list, "done")?.id).toBe("done");
  });

  it("falls back when the one asked for is gone", () => {
    expect(shootForHome(list, "deleted")?.id).toBe("waiting");
  });

  it("opens nothing when nothing waits", () => {
    expect(shootForHome([shoot("a", "done"), shoot("b", "start")])).toBeNull();
  });

  it("opens a shoot he is writing right now", () => {
    expect(shootForHome([shoot("b", "start", { writing: true })])?.id).toBe("b");
  });

  it("lists the others that wait, never the one on screen", () => {
    expect(alsoWaiting(list, "waiting").map((s) => s.id)).toEqual(["older"]);
  });

  it("says where a shoot stands in a few words", () => {
    expect(waitingWords(shoot("a", "done"))).toBe("All approved");
    expect(waitingWords(shoot("a", "drafts", { drafts: [{ kind: "carousel", state: "approved" }, { kind: "blog", state: "check" }] }))).toBe("Blog to approve");
    expect(waitingWords(shoot("a", "drafts", { drafts: [{ kind: "carousel", state: "check" }, { kind: "reel", state: "check" }] }))).toBe("2 to approve");
    expect(waitingWords(shoot("a", "start"))).toBe("Not written yet");
  });
});

describe("the line of the story", () => {
  const post = { concept: "A slow morning", generated: { concept: "A slow morning" } } as Project["carousel"];
  const reel = { hook: "POV: the cat", generated: { hook: "POV: the cat" } } as Project["reel"];
  const blog = { title: "A Saturday", generated: { title: "Saturday" } } as Project["blog"];

  it("is the idea behind the post, and his until changed", () => {
    expect(storyLine({ carousel: post, blog, reel })).toEqual({ text: "A slow morning", source: "concept", his: true });
  });

  it("falls back to the Reel's opening, then the blog's title", () => {
    expect(storyLine({ carousel: null, blog, reel })?.source).toBe("hook");
    expect(storyLine({ carousel: null, blog, reel: null })).toEqual({ text: "A Saturday", source: "title", his: false });
  });

  it("is missing when nothing is written", () => {
    expect(storyLine({ carousel: null, blog: null, reel: null })).toBeNull();
  });
});

describe("a caption before more", () => {
  it("leaves a short caption whole", () => {
    expect(captionCut("Short and sweet.\n\n#tag")).toEqual({ shown: "Short and sweet.\n\n#tag", cut: false });
  });

  it("cuts a long one at a word, with line breaks folded", () => {
    const long = `Slow Saturday\n\n${"word ".repeat(40)}`;
    const { shown, cut } = captionCut(long, 125);
    expect(cut).toBe(true);
    expect(shown.length).toBeLessThanOrEqual(126);
    expect(shown.endsWith("…")).toBe(true);
    expect(shown).not.toContain("\n");
    expect(shown.endsWith("wor…")).toBe(false);
  });
});

describe("the Reel's clock", () => {
  const shots = [beat(2), beat(3), beat(3)];

  it("shows seconds as a clock", () => {
    expect(clock(11)).toBe("0:11");
    expect(clock(65.4)).toBe("1:05");
  });

  it("knows which beat is on screen", () => {
    expect(shotAt(shots, 0)).toBe(0);
    expect(shotAt(shots, 2)).toBe(1);
    expect(shotAt(shots, 7.9)).toBe(2);
    expect(shotAt(shots, 99)).toBe(2);
  });

  it("keeps a beat between 1 and 6 seconds", () => {
    expect(withSeconds(shots, 0, -5)[0].seconds).toBe(1);
    expect(withSeconds(shots, 1, 9)[1].seconds).toBe(6);
    expect(withSeconds(shots, 1, 1).map((s) => s.seconds)).toEqual([2, 4, 3]);
  });
});

describe("the blog, a part at a time", () => {
  const body = "First paragraph.\n\n## A heading\n\nSecond paragraph.";

  it("splits into headings and paragraphs", () => {
    expect(bodyParts(body).map((p) => [p.heading, p.text])).toEqual([
      [false, "First paragraph."],
      [true, "A heading"],
      [false, "Second paragraph."],
    ]);
  });

  it("changes one part and keeps the heading's mark", () => {
    expect(bodyWith(body, 1, "New heading")).toBe("First paragraph.\n\n## New heading\n\nSecond paragraph.");
    expect(bodyWith(body, 2, "Changed.")).toBe("First paragraph.\n\n## A heading\n\nChanged.");
  });

  it("drops a part that was emptied", () => {
    expect(bodyWith(body, 1, "  ")).toBe("First paragraph.\n\nSecond paragraph.");
  });
});

describe("his face", () => {
  it("sleeps when nothing waits, and is pleased once", () => {
    expect(hisState({ writing: false, toSign: 0, justFinished: false }).state).toBe("ready");
    expect(hisState({ writing: false, toSign: 0, justFinished: false, dozing: true }).state).toBe("asleep");
    // Dozing never hides work waiting on you.
    expect(hisState({ writing: false, toSign: 1, justFinished: false, dozing: true }).state).toBe("quiet");
    expect(hisState({ writing: false, toSign: 2, justFinished: false })).toMatchObject({ state: "quiet", line: "2 still to approve." });
    expect(hisState({ writing: true, toSign: 0, justFinished: false }).state).toBe("working");
    expect(hisState({ writing: false, toSign: 0, justFinished: true }).state).toBe("pleased");
  });

  it("answers a tap with where things stand", () => {
    expect(hisAnswer({ state: "ready", toSign: 0, empty: true, n: 0 })).toMatch(/Choose photos/);
    expect(hisAnswer({ state: "quiet", toSign: 2, next: "blog", empty: false, n: 0 })).toBe("2 still to approve. The blog is next.");
    expect(hisAnswer({ state: "asleep", toSign: 0, empty: true, n: 3 })).toMatch(/up/);
    // Repeated taps turn the lines over.
    expect(hisAnswer({ state: "ready", toSign: 0, empty: true, n: 1 })).not.toBe(hisAnswer({ state: "ready", toSign: 0, empty: true, n: 0 }));
  });
});

describe("newLookFor", () => {
  it("shows the new Home only to a browser that opened /new-look", () => {
    expect(newLookFor(undefined)).toBe(false);
    expect(newLookFor("off")).toBe(false);
    expect(newLookFor("on")).toBe(process.env.NEXT_PUBLIC_CC_NEW_HOME !== "on");
  });
});
