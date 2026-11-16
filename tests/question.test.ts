import { readFile, readdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  QUESTION_SYSTEM,
  buildQuestionPrompt,
  parseQuestion,
  runNextStep,
  withAnswer,
} from "../experiments/one-question/question";
import { MockProvider } from "@/lib/ai/mock";
import type { AIProvider, AIRequest } from "@/lib/ai/provider";
import { buildNarrativePrompt } from "@/lib/prompts";
import { applyPatch } from "@/lib/service";
import { addPhoto, createProject, dataDir, getProject } from "@/lib/store";
import { PHOTO_BYTES, useTempDataDir } from "./helpers";

const QUESTION = JSON.stringify({ photo: "P2", question: "Who is walking toward the mandap here?", why: "So she can be named." });
const NARRATIVE = JSON.stringify({ paragraphs: [{ text: "The ceremony was on the lawn.", basis: ["N1"] }] });

function scripted(seen: AIRequest[] = [], question = QUESTION): AIProvider {
  return {
    name: "scripted",
    async complete(request) {
      seen.push(request);
      return request.kind === "question" ? question : NARRATIVE;
    },
  };
}

async function project() {
  const created = await createProject("Test wedding");
  for (const name of ["chairs.jpg", "walk.jpg"]) {
    await addPhoto(created.id, { bytes: PHOTO_BYTES, mimeType: "image/jpeg", originalName: name });
  }
  return applyPatch(created.id, { notes: [{ text: "The ceremony was on the lawn." }] });
}

describe("one-question experiment", () => {
  useTempDataDir();

  it("tells the model to ask one answerable question and never presume a feeling", () => {
    expect(QUESTION_SYSTEM).toMatch(/ONE question/);
    expect(QUESTION_SYSTEM).toMatch(/exactly one photo/);
    expect(QUESTION_SYSTEM).toMatch(/Never presume a feeling/);
    expect(QUESTION_SYSTEM).toMatch(/Do not guess names/);
  });

  it("reads a question, ties it to a real photo and flags obvious problems", async () => {
    const p = await project();
    expect(parseQuestion(p, QUESTION)).toMatchObject({ photoNumber: 2, fileName: "walk.jpg", warnings: [] });
    const leading = JSON.stringify({ photo: "P1", question: "How moved did you feel when she walked in?" });
    expect(parseQuestion(p, leading).warnings).toEqual(["It may presume a feeling."]);
    expect(() => parseQuestion(p, JSON.stringify({ photo: "P9", question: "Who is this?" }))).toThrowError(/usable question/);
    expect(() => parseQuestion(p, "I have no questions.")).toThrowError(/usable question/);
  });

  it("asks, waits for an answer, then writes two blind versions that differ only by the answer", async () => {
    const p = await project();
    const seen: AIRequest[] = [];
    const options = { projectId: p.id, provider: scripted(seen), outDir: path.join(dataDir(), "out") };

    const asked = await runNextStep(options);
    expect(asked.step).toBe("asked");
    expect(seen[0].kind).toBe("question");
    expect(seen[0].user).toBe(buildQuestionPrompt(p));
    expect(seen[0].images).toHaveLength(2);
    expect(await readFile(path.join(asked.folder, "question.md"), "utf8")).toContain("Who is walking toward the mandap here?");

    // No answer yet: nothing more is requested.
    expect((await runNextStep(options)).step).toBe("waiting");
    expect(seen).toHaveLength(1);

    await writeFile(path.join(asked.folder, "answer.txt"), "That is Juhi, the bride.\n");
    const compared = await runNextStep(options);
    expect(compared.step).toBe("compared");
    expect((await readdir(compared.folder)).sort()).toEqual([
      "answer.txt", "key.json", "question.md", "review.md", "state.json", "version-1.md", "version-2.md",
    ]);

    const prompts = seen.slice(1).map((request) => request.user);
    const without = buildNarrativePrompt({ ...p, narrative: null });
    expect(prompts).toContain(without);
    const withIt = prompts.find((prompt) => prompt !== without)!;
    expect(withIt).toContain("That is Juhi, the bride.");
    expect(withIt.replace(/\nN2\. .*\n/, "\n")).toBe(without);

    const key = JSON.parse(await readFile(path.join(compared.folder, "key.json"), "utf8"));
    expect([key["version-1"], key["version-2"]].sort()).toEqual(["with the answer", "without the answer"]);

    // The project itself is untouched.
    const after = await getProject(p.id);
    expect(after.notes).toHaveLength(1);
    expect(after.narrative).toBeNull();

    // The next run starts a new question rather than reusing the finished one.
    expect((await runNextStep(options)).step).toBe("asked");
  });

  it("adds the answer as the photographer's own words about that photo", async () => {
    const p = await project();
    const copy = withAnswer(p, parseQuestion(p, QUESTION), "  That is Juhi.  ");
    expect(copy.notes.at(-1)?.text).toBe('About photo 2, I was asked: "Who is walking toward the mandap here?" My answer: That is Juhi.');
    expect(p.notes).toHaveLength(1);
  });

  it("runs end to end with the placeholder writer", async () => {
    const p = await project();
    const asked = await runNextStep({ projectId: p.id, provider: new MockProvider(), outDir: path.join(dataDir(), "out") });
    expect(asked.question.photoNumber).toBe(1);
  });
});
