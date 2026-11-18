import type { AIProvider } from "@/lib/ai/provider";
import { listComponents } from "@/lib/components";
import { AppError } from "@/lib/errors";
import { SYSTEM_PROMPT, buildContext } from "@/lib/prompts";
import { applyRevisions, type RevisionPlan } from "@/lib/revise";
import { loadImages } from "@/lib/service";
import { getProject, updateProject } from "@/lib/store";
import type { DraftKind, Preference, Project } from "@/lib/types";

/**
 * The third arm: write the draft without any lessons, then have an editor
 * apply the creator's preferences with as few changes as possible.
 *
 * Hypothesis: putting lessons into the first draft as rules makes the
 * writing stiff (runs 1 and 2). An editor who only touches what breaks a
 * preference may keep the natural writing and still follow the lessons.
 *
 * Experiment only: the app does not do this.
 */

export function buildEditPrompt(project: Project, kind: DraftKind, preferences: Preference[]): string {
  const parts = listComponents(project, kind).map((part) => `[${part.id}] ${part.label}\n${part.text}`);
  const narrative = kind === "narrative" ? "" : `APPROVED NARRATIVE (approved by the photographer)\n${project.narrative?.text ?? ""}\n\n`;
  return `${buildContext(project)}

${narrative}DRAFT (in parts)
${parts.join("\n\n")}

CREATOR PREFERENCES (from this creator's own feedback on other weddings)
${preferences.map((p) => `- ${p.text}`).join("\n")}

TASK
You are this studio's editor. The draft above was written without the preferences. Make it follow them with the fewest possible changes.
- Change a part only if it breaks a preference. Leave every other part out of your reply.
- In a part you change, keep the writer's wording, rhythm and details wherever the preference allows. Do not rewrite for style, and do not tidy anything the preferences do not ask about.
- Add nothing that is not already in the draft or the confirmed material above: no new jokes, asides, opinions or details.
- A blog section keeps its "## " heading line.
- If "slides" needs to change, return it as a list of {"photo":"P1","caption":"..."}.

FORMAT
{"revisions":{"p2":"..."}}, or {"revisions":{}} when nothing needs to change.`;
}

/** Applies the edit pass to one draft. Returns how many parts the editor changed. */
export async function editPass(
  projectId: string,
  kind: DraftKind,
  preferences: Preference[],
  provider: AIProvider,
): Promise<number> {
  const project = await getProject(projectId);
  const parts = listComponents(project, kind);
  const relevant = preferences.filter((p) => p.appliesTo === "all" || p.appliesTo === kind);
  if (parts.length === 0 || relevant.length === 0) return 0;
  const plan: RevisionPlan = { targets: parts, kept: [], notes: new Map() };
  const raw = await provider.complete({
    kind,
    system: SYSTEM_PROMPT,
    user: buildEditPrompt(project, kind, relevant),
    images: kind === "blog" ? [] : await loadImages(project),
    project,
    narrative: project.narrative?.text,
    revise: parts.map((p) => p.id),
  });
  let edited: Project;
  try {
    edited = applyRevisions(project, kind, plan, raw);
  } catch (error) {
    // "No revised parts" means the editor found nothing to change.
    if (error instanceof AppError && error.message.includes("did not return any revised parts")) return 0;
    throw error;
  }
  const before = new Map(parts.map((p) => [p.id, p.text]));
  const changed = listComponents(edited, kind).filter((p) => before.get(p.id) !== p.text).length;
  await updateProject(projectId, (current) => {
    current[kind] = edited[kind] as never;
  });
  return changed;
}
