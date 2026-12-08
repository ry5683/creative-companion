import { describe, expect, it } from "vitest";
import type { AIProvider, AIRequest } from "@/lib/ai/provider";
import { MockProvider } from "@/lib/ai/mock";
import { SETTLE_SHOOTS, draftVersions, learnFromEdits, parseLesson } from "@/lib/editLessons";
import { contradictPreference, getLearning, buildLearningSection } from "@/lib/learning";
import { learnedFromEdits } from "@/lib/lessonView";
import { applyPatch, generateDraft } from "@/lib/service";
import { addPhoto, createProject, getProject } from "@/lib/store";
import { PHOTO_BYTES, useTempDataDir } from "./helpers";

/**
 * Learning from what the photographer changes before approving
 * (lib/editLessons). The AI is replaced by scripted replies.
 */

const mock = new MockProvider();

function scripted(reply: string, seen: AIRequest[] = []): AIProvider {
  return {
    name: "scripted",
    async complete(request) {
      seen.push(request);
      return request.kind === "lesson" ? reply : mock.complete(request);
    },
  };
}

/** Records each request and writes with the placeholder writer. */
function recording(seen: AIRequest[]): AIProvider {
  return {
    name: "recording",
    async complete(request) {
      seen.push(request);
      return mock.complete(request);
    },
  };
}

async function shoot(name: string, provider: AIProvider = mock) {
  const project = await createProject(name);
  await addPhoto(project.id, { bytes: PHOTO_BYTES, mimeType: "image/jpeg", originalName: "ceremony.jpg" });
  await applyPatch(project.id, { notes: [{ text: "A garden ceremony and a long night of dancing." }] });
  await generateDraft(project.id, "narrative", { provider: mock });
  await generateDraft(project.id, "carousel", { provider });
  return getProject(project.id);
}

async function editAndApprove(projectId: string, caption: string) {
  await applyPatch(projectId, { carousel: { postCaption: caption } });
  return applyPatch(projectId, { carousel: { approved: true } });
}

describe("learning from edits", () => {
  useTempDataDir();

  it("sees no edit when the photographer approved the draft as written", async () => {
    const project = await shoot("Maya and Jordan");
    expect(draftVersions(project, "carousel")).toBeNull();
    const seen: AIRequest[] = [];
    await applyPatch(project.id, { carousel: { approved: true } });
    expect(await learnFromEdits(project.id, "carousel", { provider: scripted('{"lesson":"x"}', seen) })).toBeNull();
    expect(seen).toHaveLength(0);
  });

  it("asks the AI to compare the two versions, and saves one tentative lesson", async () => {
    const project = await shoot("Maya and Jordan");
    await editAndApprove(project.id, "Golden hour, garden vows.");
    const seen: AIRequest[] = [];
    const lesson = await learnFromEdits(project.id, "carousel", {
      provider: scripted('{"lesson": "Keep captions to one short line, no emojis."}', seen),
    });
    expect(seen[0].kind).toBe("lesson");
    expect(seen[0].effort).toBe("low");
    expect(seen[0].user).toContain("Golden hour, garden vows.");
    expect(seen[0].system).toMatch(/never a fact about this shoot/i);
    expect(lesson).toMatchObject({ text: "Keep captions to one short line, no emojis.", origin: "inferred", strength: "tentative", appliesTo: "carousel" });
    expect(learnedFromEdits(lesson!)).toBe(true);
  });

  it("saves nothing when the AI finds no general lesson", async () => {
    const project = await shoot("Maya and Jordan");
    await editAndApprove(project.id, "Fixed the venue name.");
    expect(await learnFromEdits(project.id, "carousel", { provider: scripted('{"lesson": null}') })).toBeNull();
    expect((await getLearning("studio")).preferences).toHaveLength(0);
  });

  it("does nothing for a draft that is not approved", async () => {
    const project = await shoot("Maya and Jordan");
    await applyPatch(project.id, { carousel: { postCaption: "Edited but not approved." } });
    expect(await learnFromEdits(project.id, "carousel", { provider: scripted('{"lesson":"Shorter."}') })).toBeNull();
  });

  it("is used for the next shoot's drafts straight away, as a lean rather than a rule", async () => {
    const first = await shoot("Maya and Jordan");
    await editAndApprove(first.id, "Short and sweet.");
    const lesson = await learnFromEdits(first.id, "carousel", { provider: scripted('{"lesson":"Keep captions short."}') });
    const seen: AIRequest[] = [];
    const drafted = await shoot("Sam and Alex", recording(seen));
    expect(drafted.carousel?.usedPreferences).toContain(lesson!.id);
    expect(seen.at(-1)?.user ?? "").toContain("TENTATIVE PREFERENCES");
    expect(seen.at(-1)?.user ?? "").toContain("Keep captions short.");
    expect(buildLearningSection([lesson!], { project: [], draft: [] })).toContain("Keep captions short.");
  });

  it("settles after two more shoots are approved with it in use", async () => {
    const first = await shoot("Shoot 1");
    await editAndApprove(first.id, "Short.");
    const lesson = await learnFromEdits(first.id, "carousel", { provider: scripted('{"lesson":"Keep captions short."}') });
    for (let i = 2; i <= SETTLE_SHOOTS; i += 1) {
      const next = await shoot(`Shoot ${i}`);
      expect(next.carousel?.usedPreferences).toContain(lesson!.id);
      await applyPatch(next.id, { carousel: { approved: true } });
      const now = (await getLearning("studio")).preferences.find((p) => p.id === lesson!.id)!;
      expect(now.strength).toBe(i < SETTLE_SHOOTS ? "tentative" : "established");
    }
  });

  it("drops a lesson the photographer says doesn't fit, while it is still being tried", async () => {
    const first = await shoot("Shoot 1");
    await editAndApprove(first.id, "Short.");
    const lesson = await learnFromEdits(first.id, "carousel", { provider: scripted('{"lesson":"Keep captions short."}') });
    const second = await shoot("Shoot 2");
    await contradictPreference(second.id, lesson!.id, "carousel");
    const after = (await getLearning("studio")).preferences.find((p) => p.id === lesson!.id);
    expect(after?.status ?? "retired").toBe("retired");
  });

  it("reads the lesson out of a reply with text around it, and refuses anything else", () => {
    expect(parseLesson('Sure: {"lesson": "  No   hashtags. "}')).toBe("No hashtags.");
    expect(parseLesson('{"lesson": null}')).toBeNull();
    expect(parseLesson("no json here")).toBeNull();
    expect(parseLesson('{"lesson": 42}')).toBeNull();
    expect(parseLesson(`{"lesson": "${"x".repeat(400)}"}`)?.length).toBe(160);
  });
});

describe("lessons from edits matched by meaning", () => {
  useTempDataDir();

  /** Lessons come from `lessons` in turn; the meaning check answers `match`. */
  function judging(lessons: string[], match: string): AIProvider {
    return {
      name: "judging",
      async complete(request) {
        if (request.kind === "lesson") return JSON.stringify({ lesson: lessons.shift() ?? null });
        if (request.kind === "match") return match;
        return mock.complete(request);
      },
    };
  }

  it("adds a lesson in other words to the one already learned, so it settles as it repeats", async () => {
    const provider = judging(["Keep captions short.", "Get to the point quickly, no long intros."], JSON.stringify({ same: ["E1"], conflicts: [] }));
    const first = await shoot("Ana and Lee");
    await editAndApprove(first.id, "Short now.");
    const a = await learnFromEdits(first.id, "carousel", { provider });
    const second = await shoot("Bo and Kit");
    await editAndApprove(second.id, "Short again.");
    const b = await learnFromEdits(second.id, "carousel", { provider });
    expect(b?.id).toBe(a?.id);
    const learning = await getLearning("studio");
    expect(learning.preferences).toHaveLength(1);
    expect(new Set(learning.preferences[0].evidence.map((e) => e.projectId)).size).toBe(2);
  });

  it("drops a guess that goes against something the person said outright", async () => {
    const { addPreference } = await import("@/lib/learning");
    await addPreference("studio", "Always end with a question to the reader.", "all");
    const provider = judging(["End without a question."], JSON.stringify({ same: [], conflicts: ["E1"] }));
    const project = await shoot("Cy and Dee");
    await editAndApprove(project.id, "No question here.");
    expect(await learnFromEdits(project.id, "carousel", { provider })).toBeNull();
    expect((await getLearning("studio")).preferences).toHaveLength(1);
  });
});
