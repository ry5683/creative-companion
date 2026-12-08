import { createHash, randomUUID } from "node:crypto";
import { getProvider, type AIProvider } from "./ai/provider";
import { getProject, updateProject } from "./store";
import type { Project } from "./types";

/**
 * Details the photographer has already said or written in their notes
 * ("Maya and Jordan's wedding at Rosewood Barn on October 12th"), offered
 * as one-tap suggestions: Client, Venue, Date and so on. Nothing becomes a
 * confirmed detail until they tap Add.
 */

const MAX_SUGGESTIONS = 6;

export const SUGGEST_SYSTEM = `You read a wedding and event photographer's notes about one shoot and pick out the basic facts they stated, so they can confirm them with one tap.

Rules:
- Only facts stated plainly in the notes. Never infer, guess or complete anything.
- Use these labels where they fit: Client, Couple, Event, Date, Venue, Location, Planner. Up to 6 facts.
- Skip any fact already in CONFIRMED DETAILS.
- Values are short, in the photographer's own words where possible.

Reply with JSON only: {"details": [{"label": "Venue", "value": "Rosewood Barn"}]}.`;

function notesOf(project: Project): string {
  return project.notes
    .filter((n) => n.text.trim())
    .map((n) => n.text.trim())
    .join("\n")
    .slice(0, 8000);
}

/** The suggestions from the AI's reply, without any already confirmed or turned down. */
export function parseSuggestions(raw: string, project: Project): { label: string; value: string }[] {
  const match = /\{[\s\S]*\}/.exec(raw);
  if (!match) return [];
  try {
    const list = (JSON.parse(match[0]) as { details?: unknown }).details;
    if (!Array.isArray(list)) return [];
    const known = new Set(project.details.map((d) => d.value.trim().toLowerCase()));
    const dismissed = new Set((project.dismissedSuggestions ?? []).map((v) => v.toLowerCase()));
    const out: { label: string; value: string }[] = [];
    for (const entry of list) {
      const { label, value } = (entry ?? {}) as { label?: unknown; value?: unknown };
      if (typeof label !== "string" || typeof value !== "string") continue;
      const v = value.replace(/\s+/g, " ").trim().slice(0, 200);
      const l = label.trim().slice(0, 40);
      if (!v || !l || known.has(v.toLowerCase()) || dismissed.has(v.toLowerCase())) continue;
      out.push({ label: l, value: v });
    }
    return out.slice(0, MAX_SUGGESTIONS);
  } catch {
    return [];
  }
}

/** Looks at the notes for basic facts to offer. No AI call when the notes haven't changed. */
export async function suggestDetails(projectId: string, options: { provider?: AIProvider } = {}): Promise<Project> {
  const project = await getProject(projectId);
  const notes = notesOf(project);
  if (!notes) return project;
  const seen = createHash("sha256").update(notes).digest("hex").slice(0, 16);
  if (project.suggestSeen === seen) return project;
  const provider = options.provider ?? (await getProvider());
  const details = project.details.filter((d) => d.value.trim()).map((d) => `${d.label}: ${d.value}`).join("\n");
  const reply = await provider.complete({
    kind: "suggest",
    // A short judgment: the small model does it as well, for a fraction of the cost.
    size: "small",
    system: SUGGEST_SYSTEM,
    user: `CONFIRMED DETAILS\n${details || "(none)"}\n\nTHE PHOTOGRAPHER'S NOTES\n${notes}`,
    images: [],
    project,
    effort: "low",
  });
  const found = parseSuggestions(reply, project);
  return updateProject(projectId, (current) => {
    current.suggestSeen = seen;
    current.suggestedDetails = found.map((d) => ({ id: randomUUID(), ...d }));
  });
}
