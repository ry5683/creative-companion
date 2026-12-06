import { describe, expect, it } from "vitest";
import { MockProvider } from "@/lib/ai/mock";
import type { AIProvider, AIRequest } from "@/lib/ai/provider";
import { createCreator } from "@/lib/creators";
import { addPreference, applicablePreferences, editPreference, getLearning, recordFeedback } from "@/lib/learning";
import { buildMatchPrompt, judgeMeaning, parseMatch } from "@/lib/meaning";
import { buildQuestionPrompt, knownFromEarlierShoots } from "@/lib/questions";
import { suggestScope } from "@/lib/scope";
import { applyPatch, generateDraft } from "@/lib/service";
import { addPhoto, createProject, getProject } from "@/lib/store";
import { PHOTO_BYTES, useTempDataDir } from "./helpers";

const mock = new MockProvider();

/**
 * A stand-in for the small model: `answer` gets the new instruction and the
 * earlier ones (E1, E2...) and says which are the same and which conflict.
 * Every other request goes to the placeholder writer.
 */
function judge(answer: (fresh: string, earlier: string[]) => { same?: number[]; conflicts?: number[] }, seen: AIRequest[] = []): AIProvider {
  return {
    name: "judge",
    async complete(request) {
      seen.push(request);
      if (request.kind !== "match") return mock.complete(request);
      const fresh = /^NEW: (.*)$/m.exec(request.user)?.[1] ?? "";
      const earlier = [...request.user.matchAll(/^E\d+: (.*)$/gm)].map((m) => m[1]);
      const { same = [], conflicts = [] } = answer(fresh, earlier);
      return JSON.stringify({ same: same.map((i) => `E${i + 1}`), conflicts: conflicts.map((i) => `E${i + 1}`) });
    },
  };
}

/** Says two instructions are the same when both appear in one of `groups`, and conflicting when both appear in one of `against`. */
function judgeBy(groups: string[][], against: string[][] = []) {
  const together = (sets: string[][], a: string, b: string) => sets.some((g) => g.includes(a) && g.includes(b));
  return judge((fresh, earlier) => ({
    same: earlier.flatMap((e, i) => (together(groups, fresh, e) ? [i] : [])),
    conflicts: earlier.flatMap((e, i) => (together(against, fresh, e) ? [i] : [])),
  }));
}

async function shoot(name: string, creatorId?: string, venue = "Fern Hollow Farm") {
  const project = await createProject(name, creatorId);
  await addPhoto(project.id, { bytes: PHOTO_BYTES, mimeType: "image/jpeg", originalName: "one.jpg" });
  await applyPatch(project.id, { details: [{ label: "Venue", value: venue }], notes: [{ text: "Rained all day." }] });
  await generateDraft(project.id, "narrative", { provider: mock });
  await generateDraft(project.id, "carousel", { provider: mock });
  return getProject(project.id);
}

const say = (projectId: string, text: string, scope: "creator" | "draft", provider: AIProvider) =>
  recordFeedback(projectId, { kind: "carousel", component: "whole", verdict: "comment", text, scope }, { provider });

describe("reading the small model's answer", () => {
  const candidates = [
    { id: "a", text: "Never use emojis" },
    { id: "b", text: "Keep it short" },
  ];

  it("maps labels to candidates and drops anything it can't place", () => {
    expect(parseMatch('Sure: {"same":["E2","E9","x"],"conflicts":["e1","E2"]}', candidates)).toEqual({ same: ["b"], conflicts: ["a"] });
    expect(parseMatch("no json here", candidates)).toBeNull();
  });

  it("lists the earlier instructions as one line each", () => {
    expect(buildMatchPrompt("No emoji\nat all", candidates)).toBe("NEW: No emoji at all\n\nEARLIER:\nE1: Never use emojis\nE2: Keep it short");
  });

  it("runs on the small model and gives up quietly when the call fails", async () => {
    const seen: AIRequest[] = [];
    await judgeMeaning("No emoji", candidates, judge(() => ({ same: [0] }), seen));
    expect(seen[0]).toMatchObject({ kind: "match", size: "small", effort: "low" });
    const broken: AIProvider = { name: "broken", complete: () => Promise.reject(new Error("down")) };
    expect(await judgeMeaning("No emoji", candidates, broken)).toBeNull();
    expect(await judgeMeaning("No emoji", [], broken)).toBeNull();
  });
});

describe("learning by meaning", () => {
  useTempDataDir();

  it("keeps two wordings of one preference as one, for all writing", async () => {
    const provider = judgeBy([["I prefer understated captions", "Don't make my posts overly dramatic"]]);
    const a = await shoot("Mara and Joel");
    const b = await shoot("Ines and Tom");
    await say(a.id, "I prefer understated captions", "creator", provider);
    const { preference } = await say(b.id, "Don't make my posts overly dramatic", "creator", provider);
    const { preferences } = await getLearning("studio");
    expect(preferences).toHaveLength(1);
    expect(preference).toMatchObject({ text: "Don't make my posts overly dramatic", appliesTo: "all" });
    expect(preference?.evidence).toHaveLength(2);
  });

  it("learns a habit from fixes repeated in different words", async () => {
    const provider = judgeBy([["Mention the camera and lens we used", "Name the gear we shot on"]]);
    const a = await shoot("Northline");
    const b = await shoot("Brightcup");
    await say(a.id, "Mention the camera and lens we used", "draft", provider);
    const { preference } = await say(b.id, "Name the gear we shot on", "draft", provider);
    expect(preference).toMatchObject({ origin: "inferred", strength: "tentative", appliesTo: "carousel" });
  });

  it("notices a contradiction, follows the newer one, and changes nothing else until asked", async () => {
    const provider = judgeBy([], [["Never use emojis", "Add a rocket emoji at the end of every caption"]]);
    const a = await shoot("Northline");
    const { preference: old } = await say(a.id, "Never use emojis", "creator", provider);
    const { preference: fresh } = await say(a.id, "Add a rocket emoji at the end of every caption", "creator", provider);
    expect(fresh?.conflictsWith).toEqual([old?.id]);

    const learning = await getLearning("studio");
    expect(learning.preferences.map((p) => p.status)).toEqual(["active", "active"]);
    const applied = applicablePreferences(learning, await getProject(a.id), "carousel").map((p) => p.text);
    expect(applied).toEqual(["Add a rocket emoji at the end of every caption"]);

    await editPreference("studio", fresh!.id, { resolve: "other" });
    const after = await getLearning("studio");
    expect(after.preferences.find((p) => p.id === fresh!.id)).toMatchObject({ status: "retired" });
    expect(after.preferences.find((p) => p.id === fresh!.id)?.conflictsWith).toBeUndefined();
    expect(applicablePreferences(after, await getProject(a.id), "carousel").map((p) => p.text)).toEqual(["Never use emojis"]);
  });

  it("can keep the newer one, or both", async () => {
    const provider = judgeBy([], [["Keep blog posts short", "From now on, blog posts should be long and detailed"]]);
    const a = await shoot("Alvarez");
    const { preference: old } = await say(a.id, "Remember: keep blog posts short", "creator", provider);
    const { preference: fresh } = await say(a.id, "From now on, blog posts should be long and detailed", "creator", provider);
    expect(old?.text).toBe("Keep blog posts short");
    expect(fresh?.conflictsWith).toEqual([old?.id]);

    await editPreference("studio", fresh!.id, { resolve: "this" });
    expect((await getLearning("studio")).preferences.find((p) => p.id === old!.id)?.status).toBe("retired");

    await editPreference("studio", old!.id, { restore: true });
    const both = await addPreference("studio", "Never use emojis", "all");
    expect(both.conflictsWith).toBeUndefined();
  });

  it("falls back to shared words when the small model is unavailable", async () => {
    const broken: AIProvider = {
      name: "broken",
      complete: (request) => (request.kind === "match" ? Promise.reject(new Error("down")) : mock.complete(request)),
    };
    const a = await shoot("Mara and Joel");
    await say(a.id, "Never use emojis", "creator", broken);
    await say(a.id, "Remember: never use emojis", "creator", broken);
    expect((await getLearning("studio")).preferences).toHaveLength(1);
  });

  it("a forever note that names no kind of writing applies to all of it", async () => {
    const a = await shoot("Northline");
    const { preference } = await say(a.id, "Avoid hype words like epic or insane", "creator", mock);
    expect(preference?.appliesTo).toBe("all");
  });
});

describe("filing feedback", () => {
  it("tells facts, shoot-wide notes and lasting habits from one-off fixes", () => {
    expect(suggestScope("That was the second dance", "carousel").scope).toBe("fact");
    expect(suggestScope("That was too long", "carousel").scope).toBe("draft");
    expect(suggestScope("The ceremony was at 4, not 3", "carousel").scope).toBe("fact");
    expect(suggestScope("For this family, don't name the baby", "carousel").scope).toBe("project");
    expect(suggestScope("Don't make my posts overly dramatic", "carousel").scope).toBe("creator");
    expect(suggestScope("In general I like shorter blog posts", "carousel")).toEqual({ scope: "creator", appliesTo: "blog" });
  });
});

describe("questions remember earlier shoots", () => {
  useTempDataDir();

  it("sees facts confirmed at the same place by the same creator, and nothing else", async () => {
    const other = await createCreator({ name: "Someone else (fictional)" });
    const first = await shoot("Mara and Joel");
    await applyPatch(first.id, {
      details: [...first.details, { label: "Venue rule", value: "Photos in the orchard only after 5 pm" }],
    });
    const elsewhere = await shoot("Ruth and Ade", undefined, "Pine Lake Camp");
    await applyPatch(elsewhere.id, { details: [...elsewhere.details, { label: "Note", value: "Canoe exit" }] });
    const theirs = await shoot("Their shoot", other.id);
    await applyPatch(theirs.id, { details: [...theirs.details, { label: "Secret", value: "Not yours" }] });

    const latest = await shoot("Lou and Cass");
    const known = await knownFromEarlierShoots(latest);
    expect(known).toEqual(["Venue rule: Photos in the orchard only after 5 pm"]);
    const prompt = buildQuestionPrompt(latest, known);
    expect(prompt).toContain("ALREADY KNOWN FROM EARLIER SHOOTS AT THIS PLACE");
    expect(prompt).toContain("- Venue rule: Photos in the orchard only after 5 pm");
  });
});
