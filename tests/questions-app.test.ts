import { describe, expect, it } from "vitest";
import type { AIProvider, AIRequest } from "@/lib/ai/provider";
import { MockProvider } from "@/lib/ai/mock";
import { answerQuestion, askCompanionQuestion, dismissQuestion } from "@/lib/questions";
import { applyPatch } from "@/lib/service";
import { addPhoto, createProject } from "@/lib/store";
import { PHOTO_BYTES, useTempDataDir } from "./helpers";

const mock = new MockProvider();

function recording(seen: AIRequest[]): AIProvider {
  return {
    name: "recording",
    async complete(request) {
      seen.push(request);
      return mock.complete(request);
    },
  };
}

async function wedding(name: string) {
  const project = await createProject(name);
  await addPhoto(project.id, { bytes: PHOTO_BYTES, mimeType: "image/jpeg", originalName: "ceremony.jpg" });
  await addPhoto(project.id, { bytes: PHOTO_BYTES, mimeType: "image/jpeg", originalName: "dance.jpg" });
  return applyPatch(project.id, { details: [{ label: "Couple", value: name }] });
}

describe("questions in the app", () => {
  useTempDataDir();

  it("asks one question about one photo; the answer becomes a confirmed detail on that photo", async () => {
    const a = await wedding("Ana and Theo");
    const asked = await askCompanionQuestion(a.id, { provider: mock });
    const question = asked.questions![0];
    expect(question).toMatchObject({ photoId: a.photos[0].id, provider: "mock" });
    await expect(askCompanionQuestion(a.id, { provider: mock })).rejects.toMatchObject({ code: "QUESTION_OPEN" });

    const answered = await answerQuestion(a.id, question.id, "That's Theo's grandmother, Rosa.", "voice");
    expect(answered.details.at(-1)).toMatchObject({
      label: "About photo 1 (ceremony.jpg)",
      value: "That's Theo's grandmother, Rosa.",
      source: "conversation",
      photoId: a.photos[0].id,
    });
    expect(answered.questions![0]).toMatchObject({ answerSource: "voice" });

    // The next question is told what was already asked.
    const seen: AIRequest[] = [];
    const next = await askCompanionQuestion(a.id, { provider: recording(seen) });
    expect(seen[0].user).toContain("ALREADY ASKED");
    const skipped = await dismissQuestion(a.id, next.questions![1].id);
    expect(skipped.questions![1].dismissed).toBe(true);
  });
});

describe("detail provenance", () => {
  useTempDataDir();

  it("keeps where a detail came from, and its photo, when the creator edits it", async () => {
    const a = await wedding("Ana and Theo");
    const asked = await askCompanionQuestion(a.id, { provider: mock });
    const answered = await answerQuestion(a.id, asked.questions![0].id, "Theo's grandmother, Rosa.");
    const edited = await applyPatch(a.id, {
      details: answered.details.map((d) => (d.source === "conversation" ? { ...d, value: "Theo's grandmother, Rosa Alves." } : d)),
    });
    expect(edited.details.at(-1)).toMatchObject({ value: "Theo's grandmother, Rosa Alves.", source: "conversation", photoId: a.photos[0].id });
  });
});
