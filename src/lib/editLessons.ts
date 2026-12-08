import { randomUUID } from "node:crypto";
import { getProvider, type AIProvider } from "./ai/provider";
import { creatorOf } from "./creators";
import { blogToMarkdown, carouselToText, reelToText } from "./drafts";
import { getLearning, updateLearning } from "./learning";
import { judgeByWords, judgeMeaning, MAX_CANDIDATES, type Judgment } from "./meaning";
import { learnedFromEdits } from "./lessonView";
import { getProject } from "./store";
import type { DraftKind, Preference, PreferenceEvidence, Project } from "./types";

/**
 * Learning from what the photographer changes. When a draft they edited is
 * approved, the AI compares its own version with theirs and names, at most,
 * one general lesson about their style ("shorter captions, no emojis").
 *
 * The lesson is used from the next draft on, without asking, and shown with
 * an Undo. It starts tentative: a lean, not a rule. It settles once two
 * more shoots are approved with it in use and it was not undone or said not
 * to fit. Facts about one shoot (names, places, dates) are never lessons.
 */

/** Shoots, including the one it came from, after which a lesson from edits settles. */
export const SETTLE_SHOOTS = 3;
const MAX_LESSON = 160;
const MAX_DRAFT_CHARS = 8000;

type EditableKind = Exclude<DraftKind, "narrative">;
const EDITABLE: EditableKind[] = ["carousel", "blog", "reel"];

/** The draft as the AI wrote it and as the photographer approved it, as plain text; null when unchanged. */
export function draftVersions(project: Project, kind: DraftKind): { before: string; after: string } | null {
  if (!EDITABLE.includes(kind as EditableKind)) return null;
  const draft = project[kind as EditableKind];
  if (!draft) return null;
  const asText = (p: Project) => (kind === "carousel" ? carouselToText(p) : kind === "blog" ? blogToMarkdown(p) : reelToText(p));
  const original = { ...project, [kind]: { ...draft, ...draft.generated } } as Project;
  const before = asText(original).trim();
  const after = asText(project).trim();
  if (!before || !after || before === after) return null;
  return { before: before.slice(0, MAX_DRAFT_CHARS), after: after.slice(0, MAX_DRAFT_CHARS) };
}

const KIND_NAME: Record<EditableKind, string> = { carousel: "social post caption", blog: "blog post", reel: "reel script" };

export const LESSON_SYSTEM = `You help a photographer's writing assistant learn their style. You are shown a draft the assistant wrote and the version the photographer approved after editing it.

Decide whether the edits teach one general, reusable preference about how this photographer likes their writing: length, tone, formality, emojis, hashtags, punctuation, structure, words or phrases they cut or add, how they open or close.

Rules:
- Only a preference that would apply to their future shoots too. Never a fact about this shoot: no names, places, venues, dates, or details of what happened.
- If the edits only fix facts, typos or one-off details, or you cannot tell why they were made, there is no lesson.
- One lesson at most, written as a short instruction to the assistant, under 120 characters. For example: "Keep captions to two sentences, with no emojis."

Reply with JSON only: {"lesson": "..."} or {"lesson": null}.`;

export function lessonPrompt(kind: DraftKind, versions: { before: string; after: string }): string {
  const name = KIND_NAME[kind as EditableKind] ?? "draft";
  return `The assistant's ${name}:\n<<<\n${versions.before}\n>>>\n\nThe photographer's approved version:\n<<<\n${versions.after}\n>>>`;
}

/** The lesson from the AI's reply, or null. Tolerates text around the JSON. */
export function parseLesson(raw: string): string | null {
  const match = /\{[\s\S]*\}/.exec(raw);
  if (!match) return null;
  try {
    const value = (JSON.parse(match[0]) as { lesson?: unknown }).lesson;
    if (typeof value !== "string") return null;
    const lesson = value.replace(/\s+/g, " ").trim();
    return lesson ? lesson.slice(0, MAX_LESSON) : null;
  } catch {
    return null;
  }
}


/**
 * Looks at the edits in an approved draft and saves what they teach, if
 * anything. Returns the preference saved or reinforced, or null. Costs one
 * small AI call, and only when the draft was edited.
 */
export async function learnFromEdits(
  projectId: string,
  kind: DraftKind,
  options: { provider?: AIProvider } = {},
): Promise<Preference | null> {
  const project = await getProject(projectId);
  const draft = project[kind];
  if (!draft?.approved) return null;
  const versions = draftVersions(project, kind);
  if (!versions) return null;

  const provider = options.provider ?? (await getProvider());
  const reply = await provider.complete({
    kind: "lesson",
    system: LESSON_SYSTEM,
    user: lessonPrompt(kind, versions),
    images: [],
    project,
    effort: "low",
  });
  const lesson = parseLesson(reply);
  if (!lesson) return null;

  const judged = await judgeLesson(creatorOf(project), kind, lesson, provider);
  const at = new Date().toISOString();
  const evidence: PreferenceEvidence = {
    eventId: "",
    at,
    projectId,
    type: "edited",
    text: lesson,
  };
  return updateLearning(creatorOf(project), (learning) => {
    const live = learning.preferences.filter((p) => p.status !== "retired" && (p.appliesTo === kind || p.appliesTo === "all"));
    const same = live.find((p) => judged.same.includes(p.id));
    // You said otherwise yourself: that stands.
    if (!same && live.some((p) => p.origin === "explicit" && judged.conflicts.includes(p.id))) return null;
    if (same) {
      if (!same.evidence.some((e) => e.projectId === projectId)) same.evidence.push(evidence);
      same.updatedAt = at;
      settle(same);
      return same;
    }
    const preference: Preference = {
      id: randomUUID(),
      text: lesson,
      appliesTo: kind,
      origin: "inferred",
      strength: "tentative",
      status: "active",
      evidence: [evidence],
      createdAt: at,
      updatedAt: at,
    };
    // A guess it disagrees with gives way to it until you say otherwise (applicablePreferences).
    const against = live.filter((p) => judged.conflicts.includes(p.id)).map((p) => p.id);
    if (against.length) preference.conflictsWith = against;
    learning.preferences.push(preference);
    return preference;
  });
}

/**
 * Which live habits a new lesson means the same as, or goes against. Asks
 * the small model every time there is something to compare with, because
 * shared words get lessons like "End without a question" and "Always end
 * with a question" backwards. It happens only when an edited draft is
 * approved. If the call fails, shared words decide.
 */
export async function judgeLesson(creatorId: string, kind: DraftKind, lesson: string, provider?: AIProvider): Promise<Judgment> {
  const learning = await getLearning(creatorId);
  const candidates = learning.preferences
    .filter((p) => p.status !== "retired" && (p.appliesTo === kind || p.appliesTo === "all"))
    .slice(-MAX_CANDIDATES)
    .map((p) => ({ id: p.id, text: p.text }));
  if (!candidates.length) return { same: [], conflicts: [] };
  return (await judgeMeaning(lesson, candidates, provider)) ?? judgeByWords(lesson, candidates);
}

/** An inferred preference backed by enough shoots, with none against it, becomes established. */
function settle(preference: Preference): void {
  if (preference.origin !== "inferred") return;
  const shoots = new Set(preference.evidence.filter((e) => e.type !== "contradicted" && e.projectId).map((e) => e.projectId));
  const against = preference.evidence.filter((e) => e.type === "contradicted").length;
  if (shoots.size - against >= SETTLE_SHOOTS) preference.strength = "established";
}

/**
 * A draft was approved with lessons from edits in use, and none was undone
 * or said not to fit: each counts this shoot in its favour.
 */
export async function confirmUsedLessons(project: Project, kind: DraftKind): Promise<void> {
  const used = new Set(project[kind]?.usedPreferences ?? []);
  const excluded = new Set(project.excludedPreferences ?? []);
  if (used.size === 0) return;
  const at = new Date().toISOString();
  await updateLearning(creatorOf(project), (learning) => {
    for (const p of learning.preferences) {
      if (!used.has(p.id) || excluded.has(p.id) || p.status === "retired" || !learnedFromEdits(p)) continue;
      if (p.evidence.some((e) => e.projectId === project.id)) continue;
      p.evidence.push({ eventId: "", at, projectId: project.id, type: "repeated", text: "Approved with this in use." });
      p.updatedAt = at;
      settle(p);
    }
  });
}
