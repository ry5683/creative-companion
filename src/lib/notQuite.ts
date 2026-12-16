import { randomUUID } from "node:crypto";
import { blogContent, carouselContent, reelContent } from "./drafts";
import { AppError, badRequest } from "./errors";
import { notQuiteChoice, OWN_WORDS } from "./homeLead";
import { BEAT_MAX, BEAT_MIN } from "./newHome";
import { reviseDraft } from "./revise";
import { getProject, updateProject } from "./store";
import type { NotQuiteUndo, OutputKind, Project } from "./types";

/**
 * "Not quite" on Home: one tap redoes only that piece, and "Put it back"
 * brings the piece back exactly as it was.
 *
 * - A words answer (Shorter, Warmer...) or your own words adds an
 *   instruction for this draft and asks for one rewrite (lib/revise.ts).
 * - Quicker and Slower change every beat by a second, with no AI call.
 * - Before either, the piece is kept on the shoot (Project.notQuiteUndo);
 *   Put it back restores it and takes the instruction away again, so it
 *   doesn't steer the next rewrite.
 */

const KINDS: OutputKind[] = ["carousel", "blog", "reel"];

export function readKind(value: unknown): OutputKind {
  const kind = KINDS.find((k) => k === value);
  if (!kind) throw badRequest("Unknown piece.");
  return kind;
}

function snapshot(project: Project, kind: OutputKind, instructionId?: string): NotQuiteUndo {
  const at = new Date().toISOString();
  const id = instructionId ? { instructionId } : {};
  if (kind === "carousel") return { kind, content: carouselContent(project.carousel!), at, ...id };
  if (kind === "blog") return { kind, content: blogContent(project.blog!), at, ...id };
  return { kind, content: reelContent(project.reel!), at, ...id };
}

/** Every beat a second longer (1) or shorter (-1), within what a beat may hold. */
export function paced<T extends { seconds: number }>(shots: T[], step: 1 | -1): T[] {
  return shots.map((s) => ({ ...s, seconds: Math.min(BEAT_MAX, Math.max(BEAT_MIN, s.seconds + step)) }));
}

export async function notQuite(projectId: string, kindIn: unknown, choiceIn: unknown, ownWords: unknown): Promise<Project> {
  const kind = readKind(kindIn);
  const before = await getProject(projectId);
  const draft = before[kind];
  if (!draft) throw badRequest("Write this piece first.");
  if (draft.approved) throw badRequest("Press Change first: this piece is approved.", "APPROVED");

  const own = typeof ownWords === "string" ? ownWords.trim().slice(0, 600) : "";
  const choice = choiceIn === OWN_WORDS ? null : notQuiteChoice(kind, String(choiceIn));
  if (!choice && !own) throw badRequest("Say what should change.");

  if (choice?.pace) {
    const step = choice.pace;
    if (kind !== "reel") throw badRequest("Only a Reel has a pace.");
    return updateProject(projectId, (p) => {
      const reel = p.reel!;
      const next = paced(reel.shots, step);
      if (next.every((s, i) => s.seconds === reel.shots[i].seconds)) {
        throw new AppError(409, "PACE_LIMIT", step > 0 ? "Each photo is already on as long as it can be." : "Each photo is already as quick as it can be.");
      }
      p.notQuiteUndo = snapshot(p, kind);
      reel.shots = next;
      reel.approved = false;
    });
  }

  const instructionId = randomUUID();
  const text = choice?.instruction ?? `The photographer said: "${own}"`;
  await updateProject(projectId, (p) => {
    p.instructions = [...(p.instructions ?? []), { id: instructionId, scope: "draft", kind, text, source: "conversation", createdAt: new Date().toISOString() }];
    p.notQuiteUndo = snapshot(p, kind, instructionId);
  });
  try {
    const revised = await reviseDraft(projectId, kind, { wordsOnly: choice ? choice.wordsOnly === true : true });
    // The post's idea is the story's line on Home: a rewrite of the caption leaves it as it was.
    const concept = kind === "carousel" ? before.carousel!.concept : null;
    if (concept !== null && revised.carousel && revised.carousel.concept !== concept) {
      return updateProject(projectId, (p) => void (p.carousel!.concept = concept));
    }
    return revised;
  } catch (error) {
    // Nothing was rewritten: the instruction and the kept copy go again.
    await updateProject(projectId, (p) => {
      p.instructions = (p.instructions ?? []).filter((i) => i.id !== instructionId);
      if (p.notQuiteUndo?.instructionId === instructionId) delete p.notQuiteUndo;
    }).catch(() => undefined);
    throw error;
  }
}

/** Puts the piece back as it was before the last Not quite. */
export async function putBack(projectId: string, kindIn: unknown): Promise<Project> {
  const kind = readKind(kindIn);
  return updateProject(projectId, (p) => {
    const undo = p.notQuiteUndo;
    if (!undo || undo.kind !== kind || !p[kind]) throw new AppError(409, "NOTHING_TO_PUT_BACK", "There's nothing to put back.");
    if (undo.kind === "carousel") Object.assign(p.carousel!, undo.content);
    else if (undo.kind === "blog") Object.assign(p.blog!, undo.content);
    else Object.assign(p.reel!, undo.content);
    const draft = p[kind]!;
    draft.approved = false;
    draft.version = (draft.version ?? 1) + 1;
    if (undo.instructionId) p.instructions = (p.instructions ?? []).filter((i) => i.id !== undo.instructionId);
    delete p.notQuiteUndo;
  });
}
