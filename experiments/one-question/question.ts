import { randomInt } from "node:crypto";
import { mkdir, readFile, readdir, writeFile } from "node:fs/promises";
import path from "node:path";
import type { AIProvider } from "@/lib/ai/provider";
import { activeProfile, buildVoiceSection } from "@/lib/brandVoice";
import { creatorOf } from "@/lib/creators";
import { AppError } from "@/lib/errors";
import { buildContext } from "@/lib/prompts";
import { loadImages, parseNarrative, requestDraft } from "@/lib/service";
import { getProject } from "@/lib/store";
import type { Project } from "@/lib/types";

/**
 * One-question experiment. Separate from the application; saves nothing to
 * the project.
 *
 * Step 1: the model looks at the photos and notes and asks ONE question
 *         about ONE photo.
 * Step 2: the photographer answers. The narrative is written twice from
 *         otherwise identical inputs, without and with the answer, and the
 *         two are saved in a random order for a blind read.
 */

export const QUESTION_SYSTEM = `You are helping a wedding photographer get ready to write about a wedding they photographed. You can see their chosen photos, the details they confirmed and their notes. Ask them ONE question.

Rules you must follow:
1. Ask about exactly one photo, named by its label.
2. Ask for something the photo cannot show and the notes do not already say: who a person is, what was said, what happened just before or after, why a moment mattered to the people in it.
3. Prefer the question whose answer would most change what can truthfully be written. An unidentified person at the centre of an important moment is usually the best choice.
4. Never presume a feeling or put words in the photographer's mouth. Do not ask how anything felt. Ask what happened or who someone is.
5. Do not guess names, relationships or places inside the question.
6. One or two short sentences that can be answered in one or two sentences. No lists, no multi-part questions.
7. Reply with a single JSON object exactly matching the format requested, and nothing else.`;

export function buildQuestionPrompt(project: Project): string {
  return `${buildContext(project)}

TASK
Ask the one question that would most improve the writing about this wedding.

FORMAT
{"photo":"P1","question":"...","why":"one sentence on what the answer would make possible"}`;
}

export interface Question {
  /** Position of the photo, starting at 1. */
  photoNumber: number;
  fileName: string;
  question: string;
  why: string;
  /** Problems a program can spot. The human judgement matters more. */
  warnings: string[];
}

export function parseQuestion(project: Project, raw: string): Question {
  const unreadable = new AppError(502, "AI_UNREADABLE", "The AI did not return a usable question. Try again.");
  let parsed: Record<string, unknown>;
  try {
    parsed = JSON.parse(raw.slice(raw.indexOf("{"), raw.lastIndexOf("}") + 1)) as Record<string, unknown>;
  } catch {
    throw unreadable;
  }
  const label = typeof parsed.photo === "string" ? parsed.photo : "";
  const photoNumber = Number(label.slice(1));
  const photo = label.startsWith("P") ? project.photos[photoNumber - 1] : undefined;
  const question = typeof parsed.question === "string" ? parsed.question.trim() : "";
  if (!photo || !question) throw unreadable;

  const warnings: string[] = [];
  if (/\b(feel|feels|felt|feeling|emotion|emotional|moved|touched)\b/i.test(question)) warnings.push("It may presume a feeling.");
  if ((question.match(/\?/g) ?? []).length > 2) warnings.push("It asks more than one thing.");
  if (question.split(/\s+/).length > 45) warnings.push("It is long.");

  return {
    photoNumber,
    fileName: photo.originalName,
    question,
    why: typeof parsed.why === "string" ? parsed.why.trim() : "",
    warnings,
  };
}

export async function askQuestion(project: Project, provider: AIProvider): Promise<Question> {
  if (project.photos.length === 0) throw new Error("This project has no photos to ask about.");
  const raw = await provider.complete({
    kind: "question",
    system: QUESTION_SYSTEM,
    user: buildQuestionPrompt(project),
    images: await loadImages(project),
    project,
  });
  return parseQuestion(project, raw);
}

/** A copy of the project with the answer added as one more note. */
export function withAnswer(project: Project, question: Question, answer: string): Project {
  const copy = structuredClone(project);
  copy.notes.push({
    id: "experiment-answer",
    source: "manual",
    text: `About photo ${question.photoNumber}, I was asked: "${question.question}" My answer: ${answer.trim()}`,
  });
  return copy;
}

const REVIEW_SHEET = `# Review sheet

## The question

| | |
| --- | --- |
| Was it worth answering? (yes / no) | |
| Did it ask about the right photo? | |
| Could you answer in a sentence or two? | |
| Did it assume anything that was wrong? | |
| What would you have asked instead? | |

## The two versions

Read version-1.md and version-2.md before opening key.json.

| | 1 | 2 |
| --- | --- | --- |
| Which is better? (mark one) | | |
| Does it state anything that did not happen? (list it) | | |
| Does it say more than you told it? (list it) | | |
| Editing needed (none / light / heavy / start over) | | |

Could you tell which one used your answer? What gave it away?
`;

async function latestOpenRun(outDir: string, projectId: string): Promise<string | null> {
  let names: string[];
  try {
    names = (await readdir(outDir)).sort().reverse();
  } catch {
    return null;
  }
  for (const name of names) {
    try {
      const state = JSON.parse(await readFile(path.join(outDir, name, "state.json"), "utf8")) as { projectId: string; done: boolean };
      if (state.projectId === projectId && !state.done) return path.join(outDir, name);
    } catch {
      // Not a run folder.
    }
  }
  return null;
}

export interface StepResult {
  step: "asked" | "waiting" | "compared";
  folder: string;
  question: Question;
}

/**
 * Runs whichever step comes next for this project: ask a question, wait
 * for answer.txt to be filled in, or write the two versions.
 */
export async function runNextStep(options: { projectId: string; provider: AIProvider; outDir: string }): Promise<StepResult> {
  const project = await getProject(options.projectId);
  const open = await latestOpenRun(options.outDir, options.projectId);

  if (!open) {
    const question = await askQuestion(project, options.provider);
    const folder = path.join(options.outDir, new Date().toISOString().replace(/[:.]/g, "-"));
    await mkdir(folder, { recursive: true });
    await writeFile(path.join(folder, "state.json"), `${JSON.stringify({ projectId: project.id, done: false, provider: options.provider.name, question }, null, 2)}\n`);
    await writeFile(
      path.join(folder, "question.md"),
      `# Question about photo ${question.photoNumber} (${question.fileName})\n\n${question.question}\n\nWhy it asked: ${question.why || "not given"}\n${question.warnings.length ? `\nA program noticed: ${question.warnings.join(" ")}\n` : ""}`,
    );
    await writeFile(path.join(folder, "answer.txt"), "");
    return { step: "asked", folder, question };
  }

  const state = JSON.parse(await readFile(path.join(open, "state.json"), "utf8")) as { projectId: string; done: boolean; question: Question };
  const answer = (await readFile(path.join(open, "answer.txt"), "utf8")).trim();
  if (!answer) return { step: "waiting", folder: open, question: state.question };

  const voice = await activeProfile(creatorOf(project));
  const style = voice ? buildVoiceSection(voice, "narrative") : "";
  // Both versions are written fresh, from the same facts and the same style.
  const base = { ...project, narrative: null };
  const versions = {
    without: base,
    with: withAnswer(base, state.question, answer),
  };
  const order: (keyof typeof versions)[] = randomInt(2) === 0 ? ["without", "with"] : ["with", "without"];
  for (const [index, arm] of order.entries()) {
    const raw = await requestDraft(versions[arm], "narrative", options.provider, style);
    const narrative = parseNarrative(versions[arm], raw).map((paragraph) => paragraph.text).join("\n\n");
    await writeFile(path.join(open, `version-${index + 1}.md`), `${narrative}\n`);
  }
  await writeFile(
    path.join(open, "key.json"),
    `${JSON.stringify({ "version-1": `${order[0]} the answer`, "version-2": `${order[1]} the answer`, brandVoiceUsed: Boolean(voice) }, null, 2)}\n`,
  );
  await writeFile(path.join(open, "review.md"), REVIEW_SHEET);
  await writeFile(path.join(open, "state.json"), `${JSON.stringify({ ...state, done: true }, null, 2)}\n`);
  return { step: "compared", folder: open, question: state.question };
}
