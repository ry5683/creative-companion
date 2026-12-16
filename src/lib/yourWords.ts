import { randomUUID } from "node:crypto";
import { blogContent, carouselContent, reelContent } from "./drafts";
import { AppError, badRequest } from "./errors";
import { creatorOf } from "./creators";
import { reviseDraft } from "./revise";
import { getProject, updateProject } from "./store";
import { teachVoice } from "./tones";
import type { OutputKind, Project, YourWordsUndo } from "./types";

/**
 * "How would you say it?" on the first shoot (setup on Home): the
 * photographer tells the shoot in their own words, said or typed, and all
 * three pieces are rewritten in their voice, headline included.
 *
 * - The words are kept twice: as a note on this shoot (facts, so the
 *   rewrite may use what they said happened) and as something they said
 *   for Your voice (style only; lib/tones.ts teachVoice). Only words are
 *   kept, never a recording.
 * - Before rewriting, every piece is kept on the shoot (Project.yourWordsUndo)
 *   so "Not quite" can put all three back exactly as they were.
 * - Pieces are rewritten one after another (a shoot is saved whole, so two
 *   rewrites at once could undo each other). An approved piece is left alone.
 * - Works on the sample shoot too: it is the one rewrite setup needs, and
 *   what it teaches is about the person, not the sample.
 */

export const MAX_WORDS = 1500;
const KINDS: OutputKind[] = ["carousel", "blog", "reel"];

/** The instruction each piece is rewritten with. Pure. */
export function yourWordsInstruction(words: string): string {
  return `The photographer told this shoot in their own words: "${words}". Rewrite it the way they would say it: keep their own phrases where they fit, use what they said happened, sound like them rather than like a brochure, and add nothing they didn't say or the photos don't show.`;
}

export async function inYourWords(projectId: string, wordsIn: unknown, howIn: unknown): Promise<Project> {
  const words = typeof wordsIn === "string" ? wordsIn.trim().slice(0, MAX_WORDS) : "";
  if (words.length < 3) throw badRequest("Say or type a little about the shoot first.");
  const how = howIn === "said" ? "said" : "typed";
  const before = await getProject(projectId);
  const kinds = KINDS.filter((k) => before[k] && !before[k]!.approved);
  if (!kinds.length) throw badRequest("There's nothing left to rewrite: every piece is approved.");

  const noteId = randomUUID();
  const ids = Object.fromEntries(kinds.map((k) => [k, randomUUID()])) as Partial<Record<OutputKind, string>>;
  const text = yourWordsInstruction(words);
  await updateProject(projectId, (p) => {
    const undo: YourWordsUndo = { at: new Date().toISOString(), noteId, instructionIds: Object.values(ids) as string[] };
    if (p.carousel && ids.carousel) undo.carousel = carouselContent(p.carousel);
    if (p.blog && ids.blog) undo.blog = blogContent(p.blog);
    if (p.reel && ids.reel) undo.reel = reelContent(p.reel);
    p.yourWordsUndo = undo;
    p.notes = [...(p.notes ?? []), { id: noteId, text: words, source: how === "said" ? "voice" : "manual" }];
    const at = new Date().toISOString();
    p.instructions = [...(p.instructions ?? []), ...kinds.map((kind) => ({ id: ids[kind]!, scope: "draft" as const, kind, text, source: "conversation" as const, createdAt: at }))];
  });
  // Style for every shoot after this one (Your voice), whatever happens below.
  await teachVoice(creatorOf(before), words, how, "How would you say it?").catch(() => undefined);

  let saved: Project | null = null;
  try {
    for (const kind of kinds) saved = await reviseDraft(projectId, kind, { wordsOnly: true });
  } catch (error) {
    // Pieces not reached keep their instruction out of later rewrites; the ones done stay done.
    await updateProject(projectId, (p) => {
      const left = new Set(kinds.filter((k) => !p[k] || (p[k]!.version ?? 1) === (before[k]!.version ?? 1)).map((k) => ids[k]));
      p.instructions = (p.instructions ?? []).filter((i) => !left.has(i.id));
      if (!saved) {
        p.notes = (p.notes ?? []).filter((n) => n.id !== noteId);
        delete p.yourWordsUndo;
      }
    }).catch(() => undefined);
    throw error;
  }
  return saved!;
}

/** Puts all three back as they were before "How would you say it?", and forgets that shoot note. */
export async function putBackYourWords(projectId: string): Promise<Project> {
  return updateProject(projectId, (p) => {
    const undo = p.yourWordsUndo;
    if (!undo) throw new AppError(409, "NOTHING_TO_PUT_BACK", "There's nothing to put back.");
    for (const kind of KINDS) {
      const content = undo[kind];
      const draft = p[kind];
      if (!content || !draft) continue;
      Object.assign(draft, content);
      draft.approved = false;
      draft.version = (draft.version ?? 1) + 1;
    }
    const gone = new Set(undo.instructionIds);
    p.instructions = (p.instructions ?? []).filter((i) => !gone.has(i.id));
    p.notes = (p.notes ?? []).filter((n) => n.id !== undo.noteId);
    delete p.yourWordsUndo;
  });
}
