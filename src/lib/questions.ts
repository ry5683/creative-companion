import { randomUUID } from "node:crypto";
import { getProvider, type AIProvider } from "./ai/provider";
import { AppError, badRequest, notFound } from "./errors";
import { logEvent } from "./learning";
import { buildContext } from "./prompts";
import { loadImages } from "./service";
import { creatorOf } from "./creators";
import { getProject, listProjects, updateProject } from "./store";
import type { CompanionQuestion, ContextSource, Project } from "./types";

/**
 * The companion asks one question at a time about something the photos and
 * notes cannot show. The answer becomes a confirmed detail tied to the
 * photo, so it is used as a fact by every later draft. An unanswered
 * question changes nothing: missing facts stay missing.
 */

export const QUESTION_SYSTEM = `You are helping a photographer or videographer get ready to write about a shoot they did. You can see their chosen photos, the details they confirmed and their notes. Ask them ONE question.

Rules you must follow:
1. Ask about exactly one photo, named by its label.
2. Ask for something the photo cannot show and the notes do not already say: who a person is, what was said, what happened just before or after, why a moment mattered to the people in it.
3. Prefer the question whose answer would most change what can truthfully be written. An unidentified person at the centre of an important moment is usually the best choice.
4. Never presume a feeling or put words in the photographer's mouth. Do not ask how anything felt. Ask what happened or who someone is.
5. Do not guess names, relationships or places inside the question.
6. One or two short sentences that can be answered in one or two sentences. No lists, no multi-part questions.
7. Reply with a single JSON object exactly matching the format requested, and nothing else.`;

/**
 * The question request. `known` lists facts confirmed on this creator's
 * earlier shoots at the same place (see knownFromEarlierShoots), so the
 * companion doesn't ask again what it was already told there.
 */
export function buildQuestionPrompt(project: Project, known: string[] = []): string {
  const asked = (project.questions ?? []).map((q) => `- ${q.question}`);
  return `${buildContext(project)}
${asked.length ? `\nALREADY ASKED (do not ask these again or ask the same thing in other words)\n${asked.join("\n")}\n` : ""}${
    known.length
      ? `\nALREADY KNOWN FROM EARLIER SHOOTS AT THIS PLACE (do not ask about these; they are not facts about this shoot unless the notes say so)\n${known.map((k) => `- ${k}`).join("\n")}\n`
      : ""
  }
TASK
Ask the one question that would most improve the writing about this shoot.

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

const MAX_KNOWN = 12;
/** The detail that names where a shoot happened. */
const PLACE_LABEL = /^\s*(venue|location|place)\s*$/i;

/** Where a shoot happened, from its confirmed details, lowercased for comparing. Empty when no detail says. */
function placeOf(project: Pick<Project, "details">): string {
  return project.details.find((d) => PLACE_LABEL.test(d.label))?.value.trim().toLowerCase() ?? "";
}

/**
 * Facts the creator confirmed on their earlier shoots at the same place as
 * this one ("Fern Hollow only allows photos in the orchard after 5 pm"),
 * newest first. Only this creator's shoots are read.
 */
export async function knownFromEarlierShoots(project: Project): Promise<string[]> {
  const place = placeOf(project);
  if (!place) return [];
  const creatorId = creatorOf(project);
  const known: string[] = [];
  const others = (await listProjects())
    .filter((s) => s.id !== project.id && s.creatorId === creatorId && !s.sample)
    .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  for (const summary of others) {
    let other: Project;
    try {
      other = await getProject(summary.id);
    } catch {
      continue; // Deleted while reading.
    }
    if (placeOf(other) !== place) continue;
    for (const detail of other.details) {
      if (PLACE_LABEL.test(detail.label) || !detail.value.trim()) continue;
      const line = `${detail.label}: ${detail.value}`.replace(/\s+/g, " ").slice(0, 300);
      if (!known.includes(line)) known.push(line);
      if (known.length >= MAX_KNOWN) return known;
    }
  }
  return known;
}

export async function askQuestion(project: Project, provider: AIProvider): Promise<Question> {
  if (project.photos.length === 0) throw new Error("This project has no photos to ask about.");
  const raw = await provider.complete({
    kind: "question",
    // Planning, not writing in their voice: medium thinking is plenty and costs less.
    effort: "medium",
    system: QUESTION_SYSTEM,
    user: buildQuestionPrompt(project, await knownFromEarlierShoots(project)),
    images: await loadImages(project),
    project,
  });
  return parseQuestion(project, raw);
}


/* ----------------------------------------------------------- in the app */

const MAX_OPEN = 1;

/** Asks one new question and saves it on the project. */
export async function askCompanionQuestion(projectId: string, options: { provider?: AIProvider } = {}): Promise<Project> {
  const project = await getProject(projectId);
  if (project.photos.length === 0) throw badRequest("Add photos first, so there is something to ask about.", "NO_PHOTOS");
  const open = (project.questions ?? []).filter((q) => !q.answer && !q.dismissed);
  if (open.length >= MAX_OPEN) throw badRequest("Answer or skip the open question first.", "QUESTION_OPEN");
  const ai = options.provider ?? (await getProvider());
  const question = await askQuestion(project, ai);
  const photo = project.photos[question.photoNumber - 1];
  const provider = ai.name;
  return updateProject(projectId, (current) => {
    current.questions = current.questions ?? [];
    current.questions.push({
      id: randomUUID(),
      photoId: photo?.id ?? null,
      question: question.question,
      why: question.why,
      askedAt: new Date().toISOString(),
      provider,
    });
  });
}

function photoLabel(project: Project, photoId: string | null): string {
  const index = project.photos.findIndex((p) => p.id === photoId);
  return index >= 0 ? `About photo ${index + 1} (${project.photos[index].originalName})` : "From a question";
}

/**
 * Saves the creator's answer, after they have corrected any transcript,
 * as a confirmed detail about that photo.
 */
export async function answerQuestion(
  projectId: string,
  questionId: string,
  answer: string,
  source: ContextSource = "manual",
): Promise<Project> {
  const text = answer.trim().slice(0, 1000);
  if (!text) throw badRequest("Type or say an answer, or skip the question.");
  const saved = await updateProject(projectId, (project) => {
    const question = (project.questions ?? []).find((q) => q.id === questionId);
    if (!question) throw notFound("Question");
    if (question.answer) throw new AppError(409, "ALREADY_ANSWERED", "This question already has an answer. Edit the detail instead.");
    const detailId = randomUUID();
    project.details.push({
      id: detailId,
      label: photoLabel(project, question.photoId),
      value: text,
      source: "conversation",
      ...(question.photoId ? { photoId: question.photoId } : {}),
    });
    Object.assign(question, { answer: text, answerSource: source === "voice" ? "voice" : "manual", answeredAt: new Date().toISOString(), detailId });
  });
  await logEvent(saved, "question", "comment", { text: "", source, scope: "fact", component: questionId });
  return saved;
}

export async function dismissQuestion(projectId: string, questionId: string): Promise<Project> {
  const saved = await updateProject(projectId, (project) => {
    const question = (project.questions ?? []).find((q) => q.id === questionId);
    if (!question) throw notFound("Question");
    question.dismissed = true;
  });
  // A skipped question is evidence about the question, not about the writing.
  await logEvent(saved, "question", "reject", { component: questionId });
  return saved;
}

export type { CompanionQuestion };
