import { describe, expect, it } from "vitest";
import { buildReport, factWords, monthBounds, monthName, partName, readMonth, shiftMonth, voiceWords } from "@/lib/monthlyReport";
import type { CreatorLearning, FeedbackEvent, Project } from "@/lib/types";

const DEC = "2026-12";
const at = (day: number, month = 12) => `2026-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}T15:00:00.000Z`;

function shoot(id: string, created: string, caption: string, written = caption): Project {
  const content = { concept: "", slides: [], postCaption: caption };
  return {
    id,
    name: "Ana and Theo",
    createdAt: created,
    updatedAt: created,
    details: [{ id: "d1", label: "Venue", value: "Rosewood Barn", source: "manual" }],
    notes: [],
    photos: [],
    narrative: null,
    blog: null,
    carousel: { approved: true, generatedAt: "", provider: "mock", ...content, generated: { ...content, postCaption: written }, narrativeSnapshot: "" },
  };
}

let n = 0;
function event(projectId: string, verdict: FeedbackEvent["verdict"], when: string, extra: Partial<FeedbackEvent> = {}): FeedbackEvent {
  return { id: `e${n++}`, at: when, projectId, kind: "carousel", component: "whole", version: 1, verdict, text: "", scope: null, source: "manual", snapshot: "", ...extra };
}

const TONES = [
  { id: "punchier" as const, name: "Punchier" },
  { id: "warmer" as const, name: "Warmer" },
];

function report(projects: Project[], learning: CreatorLearning) {
  return buildReport({
    month: DEC,
    creatorId: "studio",
    creatorName: "Maya",
    learning,
    projects,
    bounds: monthBounds(DEC),
    before: monthBounds(shiftMonth(DEC, -1)),
    toneNames: TONES,
  });
}

describe("months", () => {
  it("are read, moved and named", () => {
    expect(readMonth("2026-12")).toBe("2026-12");
    expect(readMonth("2026-13")).toBeNull();
    expect(shiftMonth("2026-01", -1)).toBe("2025-12");
    expect(shiftMonth("2026-12", 1)).toBe("2027-01");
    expect(monthName("2026-12")).toBe("December 2026");
  });

  it("start at the photographer's own midnight", () => {
    // Pacific time is 480 minutes behind UTC: December starts at 08:00 UTC.
    expect(new Date(monthBounds(DEC, 480).from).toISOString()).toBe("2026-12-01T08:00:00.000Z");
  });
});

describe("voice words", () => {
  it("skip short and common words, and the shoot's own names", () => {
    expect([...voiceWords("The fog lifted and we were golden, honestly golden. Rosewood!", voiceWords("Rosewood Barn"))]).toEqual([
      "lifted",
      "golden",
      "honestly",
    ]);
  });

  it("know the shoot's names, from its details and the capitalized words in its notes", () => {
    const facts = factWords({
      name: "Ana and Theo",
      details: [{ id: "d", label: "Venue", value: "Rosewood Barn", source: "manual" }],
      notes: [{ id: "n", text: "Fog in the morning. Cake by Bloom Bakery, flowers from Petal and Stem.", source: "manual" }],
    });
    expect([...facts].sort()).toEqual(["bakery", "barn", "bloom", "petal", "rosewood", "stem", "theo"]);
  });

  it("name the part of a draft that was changed", () => {
    expect(partName("hook")).toBe("Openings and titles");
    expect(partName("slides")).toBe("Photo picks");
    expect(partName("p2")).toBe("The words");
  });
});

describe("the monthly report", () => {
  const a = shoot("a", at(2), "Fog lifted over the meadow, quiet and golden.");
  const b = shoot("b", at(9), "Golden hour and a quiet meadow walk, honestly perfect.", "Sunset and a meadow walk, truly amazing.");
  const c = shoot("c", at(20, 11), "November shoot, golden.");

  const learning: CreatorLearning = {
    preferences: [
      { id: "p1", text: "Keep openings short", appliesTo: "all", origin: "explicit", strength: "established", status: "active", evidence: [], createdAt: at(10), updatedAt: at(10) },
      { id: "p2", text: "Old habit", appliesTo: "all", origin: "inferred", strength: "tentative", status: "retired", evidence: [], createdAt: at(11), updatedAt: at(11) },
    ],
    events: [
      event("c", "approve", at(21, 11)),
      event("a", "approve", at(3)),
      event("b", "comment", at(10), { text: "Less salesy, please", component: "postCaption", scope: "draft" }),
      event("b", "reject", at(10), { text: "less salesy please", component: "hook", scope: "draft" }),
      event("b", "revise", at(10)),
      event("b", "approve", at(11), { version: 2, edited: true }),
    ],
    tones: {
      punchier: { liked: 1, likedOn: [], passed: 1, streak: 0, restUntil: 0, offered: [{ projectId: "b", kind: "carousel", answer: "yes", answeredAt: at(10) }, { projectId: "a", kind: "carousel", answer: "no", answeredAt: at(4) }] },
    },
  };

  const r = report([a, b, c], learning);

  it("counts the month's approvals, first tries and shoots, and the month before", () => {
    expect(r.shoots).toBe(2);
    expect(r.approved).toEqual({ social: 2, blog: 0, tiktok: 0, total: 2 });
    expect(r.firstTry).toBe(1);
    expect(r.edited).toBe(1);
    expect(r.rewrites).toBe(1);
    expect(r.before).toEqual({ approved: 1, firstTry: 1 });
    expect(r.minutesSaved).toBe(40);
    expect(r.posts[0]).toMatchObject({ projectId: "a", firstTry: true });
  });

  it("finds the words that landed and the words the photographer brought in or took out", () => {
    expect(r.wordsLanded.slice(0, 3)).toEqual([
      { word: "golden", posts: 2 },
      { word: "meadow", posts: 2 },
      { word: "quiet", posts: 2 },
    ]);
    expect(r.wordsAdded.map((w) => w.word)).toEqual(expect.arrayContaining(["golden", "honestly", "quiet"]));
    expect(r.wordsCut.map((w) => w.word)).toEqual(expect.arrayContaining(["amazing", "sunset", "truly"]));
  });

  it("groups what was asked to change, and says which parts", () => {
    expect(r.changedMost).toEqual([{ text: "Less salesy, please", times: 2 }]);
    expect(r.partsChanged).toEqual([
      { part: "The words", times: 1 },
      { part: "Openings and titles", times: 1 },
    ]);
  });

  it("lists the tones answered and what was learned this month", () => {
    expect(r.tones).toEqual([{ id: "punchier", name: "Punchier", yes: 1, no: 1 }]);
    expect(r.learned).toEqual([{ text: "Keep openings short", established: true }]);
  });

  it("counts a post approved twice in a month once, and not one taken back", () => {
    const twice = report([a], { preferences: [], events: [event("a", "approve", at(3)), event("a", "unapprove", at(4)), event("a", "approve", at(5))] });
    expect(twice.approved.total).toBe(1);
    const takenBack = report([a], { preferences: [], events: [event("a", "approve", at(3)), event("a", "unapprove", at(4))] });
    expect(takenBack.approved.total).toBe(0);
  });

  it("is empty for a month with nothing in it", () => {
    const empty = report([c], { preferences: [], events: [] });
    expect(empty.approved.total).toBe(0);
    expect(empty.shoots).toBe(0);
    expect(empty.wordsLanded).toEqual([]);
  });
});
