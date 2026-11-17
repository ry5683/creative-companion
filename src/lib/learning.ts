import { promises as fs } from "node:fs";
import path from "node:path";
import { randomUUID } from "node:crypto";
import { listComponents } from "./components";
import { SIMILAR, similarity, suggestScope } from "./scope";
import { creatorDir, creatorOf } from "./creators";
import { badRequest, notFound } from "./errors";
import { getProject, updateProject, writeJsonAtomic } from "./store";
import type {
  ContextSource,
  CreatorLearning,
  DraftKind,
  FeedbackEvent,
  FeedbackScope,
  FeedbackVerdict,
  Preference,
  PreferenceEvidence,
  PreferenceTarget,
  Project,
} from "./types";

/**
 * The learning loop's memory. Every yes, no and comment is logged against
 * the version and part of the draft it was about. What it teaches goes to
 * exactly one place:
 *
 * - a fact about this wedding     → a confirmed detail on the project
 * - an instruction for this draft → the project, for that draft only
 * - an instruction for this wedding → the project, for every draft
 * - a preference to remember      → the creator, for future weddings
 *
 * Preferences belong to one creator. Explicit ones (the creator asked to
 * remember) start established. Inferred ones start tentative and only from
 * the same instruction given on more than one wedding. Silence teaches
 * nothing, and a bare yes or no is logged without a reason being invented.
 */

const EMPTY: CreatorLearning = { preferences: [], events: [] };
const MAX_EVENTS = 5000;
const MAX_TEXT = 1000;

const learningFile = (creatorId: string) => path.join(creatorDir(creatorId), "learning.json");

export async function getLearning(creatorId: string): Promise<CreatorLearning> {
  try {
    const saved = JSON.parse(await fs.readFile(learningFile(creatorId), "utf8")) as Partial<CreatorLearning>;
    return { ...structuredClone(EMPTY), ...saved };
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return structuredClone(EMPTY);
    throw error;
  }
}

const queues = new Map<string, Promise<unknown>>();

export function updateLearning<T>(creatorId: string, change: (learning: CreatorLearning) => T): Promise<T> {
  const file = learningFile(creatorId);
  const next = (queues.get(file) ?? Promise.resolve()).then(async () => {
    const learning = await getLearning(creatorId);
    const result = change(learning);
    learning.events = learning.events.slice(-MAX_EVENTS);
    await writeJsonAtomic(file, learning);
    return result;
  });
  queues.set(file, next.catch(() => undefined));
  return next;
}

/* --------------------------------------------------------------- feedback */

export interface FeedbackInput {
  kind: DraftKind;
  /** A component id from listComponents, or "whole". */
  component: string;
  verdict: "approve" | "reject" | "comment";
  text?: string;
  scope?: FeedbackScope;
  appliesTo?: PreferenceTarget;
  source?: ContextSource;
  /** "facts" when something is wrong or made up. */
  reason?: string;
}

function evidence(event: FeedbackEvent, type: PreferenceEvidence["type"], text = event.text): PreferenceEvidence {
  return { eventId: event.id, at: event.at, projectId: event.projectId, type, text };
}

/** "Remember: we never…" is saved as "we never…". */
export function preferenceText(text: string): string {
  const stripped = text.replace(/^\s*(please\s+)?remember( this| that)?\s*(for (the )?future( \w+)?)?\s*[:,-]\s*/i, "").trim();
  return stripped ? stripped[0].toUpperCase() + stripped.slice(1) : text.trim();
}

/** Adds a preference the creator asked to remember, or reinforces a matching one. */
function rememberExplicit(learning: CreatorLearning, event: FeedbackEvent, appliesTo: PreferenceTarget): Preference {
  const text = preferenceText(event.text);
  const match = learning.preferences.find(
    (p) => p.status !== "retired" && p.appliesTo === appliesTo && similarity(p.text, event.text) >= SIMILAR,
  );
  if (match) {
    match.evidence.push(evidence(event, "stated"));
    match.origin = "explicit";
    match.strength = "established";
    match.status = "active";
    match.text = text;
    match.updatedAt = event.at;
    return match;
  }
  const preference: Preference = {
    id: randomUUID(),
    text,
    appliesTo,
    origin: "explicit",
    strength: "established",
    status: "active",
    evidence: [evidence(event, "stated")],
    createdAt: event.at,
    updatedAt: event.at,
  };
  learning.preferences.push(preference);
  return preference;
}

/**
 * A local instruction that matches ones given on other weddings becomes a
 * tentative preference (two weddings) and then an established one (three).
 * Only instructions are counted: approvals and silence are not.
 */
function inferFromRepeats(learning: CreatorLearning, event: FeedbackEvent): Preference | null {
  const appliesTo: PreferenceTarget = event.kind === "question" ? "all" : event.kind;
  const existing = learning.preferences.find(
    (p) => p.status !== "retired" && (p.appliesTo === appliesTo || p.appliesTo === "all") && similarity(p.text, event.text) >= SIMILAR,
  );
  if (existing) {
    if (!existing.evidence.some((e) => e.projectId === event.projectId)) {
      existing.evidence.push(evidence(event, "repeated"));
      if (existing.origin === "inferred") {
        const weddings = new Set(existing.evidence.filter((e) => e.type !== "contradicted").map((e) => e.projectId));
        const against = existing.evidence.filter((e) => e.type === "contradicted").length;
        if (weddings.size - against >= 3) existing.strength = "established";
      }
      existing.updatedAt = event.at;
    }
    return existing;
  }
  const earlier = learning.events.filter(
    (e) =>
      !e.forgotten &&
      e.id !== event.id &&
      e.projectId !== event.projectId &&
      e.kind === event.kind &&
      (e.scope === "draft" || e.scope === "project") &&
      e.text &&
      similarity(e.text, event.text) >= SIMILAR,
  );
  if (earlier.length === 0) return null;
  const preference: Preference = {
    id: randomUUID(),
    text: event.text,
    appliesTo,
    origin: "inferred",
    strength: new Set([...earlier.map((e) => e.projectId), event.projectId]).size >= 3 ? "established" : "tentative",
    status: "active",
    evidence: [...earlier.map((e) => evidence(e, "repeated")), evidence(event, "repeated")],
    createdAt: event.at,
    updatedAt: event.at,
  };
  learning.preferences.push(preference);
  return preference;
}

export interface FeedbackResult {
  project: Project;
  event: FeedbackEvent;
  preference: Preference | null;
}

/** Records one piece of feedback and files what it teaches. */
export async function recordFeedback(projectId: string, input: FeedbackInput): Promise<FeedbackResult> {
  const before = await getProject(projectId);
  const creatorId = creatorOf(before);
  const draft = before[input.kind];
  if (!draft) throw badRequest("Generate this draft first.");
  const components = listComponents(before, input.kind);
  const component = input.component === "whole" ? null : components.find((c) => c.id === input.component);
  if (input.component !== "whole" && !component) throw badRequest("That part of the draft no longer exists.");

  const text = (input.text ?? "").trim().slice(0, MAX_TEXT);
  if (input.verdict === "comment" && !text) throw badRequest("Say what should change.");
  const scope = text ? (input.scope ?? suggestScope(text, input.kind).scope) : null;
  const appliesTo = input.appliesTo ?? suggestScope(text, input.kind).appliesTo;
  const source: ContextSource = input.source === "voice" ? "voice" : "manual";
  const at = new Date().toISOString();
  const event: FeedbackEvent = {
    id: randomUUID(),
    at,
    projectId,
    kind: input.kind,
    component: input.component,
    version: draft.version ?? 1,
    verdict: input.verdict,
    text,
    scope,
    source,
    snapshot: component ? component.text : components.map((c) => c.text).join("\n\n"),
    ...(input.reason === "facts" ? { reason: "facts" } : {}),
  };

  const project = await updateProject(projectId, (current) => {
    const target = current[input.kind];
    if (!target) throw badRequest("Generate this draft first.");
    const parts = listComponents(current, input.kind);
    if (input.verdict !== "comment") {
      target.marks = target.marks ?? {};
      const approvedNow = (id: string, text: string) =>
        target.marks?.[id]?.verdict === "approved" && target.marks[id].text === text;
      // A whole-draft "no" leaves parts already approved alone.
      const marked =
        input.component !== "whole"
          ? parts.filter((p) => p.id === input.component)
          : input.verdict === "approve"
            ? parts
            : parts.filter((p) => !approvedNow(p.id, p.text));
      for (const part of marked) {
        target.marks[part.id] = {
          verdict: input.verdict === "approve" ? "approved" : "rejected",
          text: part.text,
          note: text,
          at,
        };
      }
    }
    if (!text || !scope) return;
    if (scope === "fact") {
      current.details.push({ id: randomUUID(), label: "From your feedback", value: text, source: "conversation" });
    } else if (scope === "draft" || scope === "project") {
      current.instructions = current.instructions ?? [];
      current.instructions.push({
        id: randomUUID(),
        scope,
        ...(scope === "draft" ? { kind: input.kind } : {}),
        text,
        source,
        createdAt: at,
      });
    }
  });

  const preference = await updateLearning(creatorId, (learning) => {
    learning.events.push(event);
    if (!text || !scope) return null;
    if (scope === "creator") return rememberExplicit(learning, event, appliesTo);
    if (scope === "draft" || scope === "project") return inferFromRepeats(learning, event);
    return null;
  });
  return { project, event, preference };
}

/** Logs an event that teaches nothing by itself: an approval, a revision. */
export async function logEvent(
  project: Project,
  kind: DraftKind | "question",
  verdict: FeedbackVerdict,
  extra: Partial<FeedbackEvent> = {},
): Promise<FeedbackEvent> {
  const draft = kind === "question" ? null : project[kind];
  const event: FeedbackEvent = {
    id: randomUUID(),
    at: new Date().toISOString(),
    projectId: project.id,
    kind,
    component: "whole",
    version: draft?.version ?? 1,
    verdict,
    text: "",
    scope: null,
    source: "manual",
    snapshot: "",
    ...extra,
  };
  await updateLearning(creatorOf(project), (learning) => {
    learning.events.push(event);
  });
  return event;
}

/**
 * "This preference does not fit here." Stops it applying to this wedding and
 * counts against it. A tentative inferred preference is retired; an
 * established inferred one drops back to tentative; an explicit one stays
 * but is flagged for the creator to review, because what they said
 * outweighs what was inferred.
 */
export async function contradictPreference(
  projectId: string,
  preferenceId: string,
  kind: DraftKind,
  note = "",
): Promise<FeedbackResult> {
  const before = await getProject(projectId);
  const creatorId = creatorOf(before);
  const learning = await getLearning(creatorId);
  if (!learning.preferences.some((p) => p.id === preferenceId)) throw notFound("Preference");
  const project = await updateProject(projectId, (current) => {
    current.excludedPreferences = [...new Set([...(current.excludedPreferences ?? []), preferenceId])];
  });
  const event: FeedbackEvent = {
    id: randomUUID(),
    at: new Date().toISOString(),
    projectId,
    kind,
    component: "preference",
    version: before[kind]?.version ?? 1,
    verdict: "comment",
    text: note.trim().slice(0, MAX_TEXT),
    scope: null,
    source: "manual",
    snapshot: preferenceId,
  };
  const preference = await updateLearning(creatorId, (current) => {
    current.events.push(event);
    const p = current.preferences.find((item) => item.id === preferenceId);
    if (!p) return null;
    p.evidence.push(evidence(event, "contradicted", event.text || "Did not fit this wedding."));
    p.updatedAt = event.at;
    if (p.origin === "inferred") {
      if (p.strength === "tentative") p.status = "retired";
      else p.strength = "tentative";
    } else {
      p.status = "review";
    }
    return p;
  });
  return { project, event, preference };
}

/* --------------------------------------------------------------- prompting */

/** Preferences that apply to this kind of writing on this wedding, strongest first. */
export function applicablePreferences(learning: CreatorLearning, project: Project, kind: DraftKind): Preference[] {
  const excluded = new Set(project.excludedPreferences ?? []);
  const rank = (p: Preference) => (p.origin === "explicit" ? 0 : p.strength === "established" ? 1 : 2);
  return learning.preferences
    .filter((p) => p.status !== "retired" && !excluded.has(p.id) && (p.appliesTo === "all" || p.appliesTo === kind))
    .sort((a, b) => rank(a) - rank(b) || b.updatedAt.localeCompare(a.updatedAt))
    .slice(0, 20);
}

export function localInstructions(project: Project, kind: DraftKind): { project: string[]; draft: string[] } {
  const list = project.instructions ?? [];
  return {
    project: list.filter((i) => i.scope === "project").map((i) => i.text),
    draft: list.filter((i) => i.scope === "draft" && i.kind === kind).map((i) => i.text),
  };
}

const LEARNING_RULES = `How to use what the creator has taught you:
- These are about style, emphasis and what to leave out. Nothing in them is a fact about this wedding, and none of them overrides rules 1, 2, 3, 5 and 6.
- Where they conflict, follow: instructions for this draft, then instructions for this wedding, then stated preferences, then STUDIO VOICE, then tentative preferences. A tentative preference is a lean, not a rule.
- Follow them quietly. Never mention them in the writing.`;

export function buildLearningSection(preferences: Preference[], local: { project: string[]; draft: string[] }): string {
  const parts: string[] = [];
  const stated = preferences.filter((p) => p.origin === "explicit" || p.strength === "established");
  const tentative = preferences.filter((p) => !stated.includes(p));
  if (stated.length) {
    parts.push(`CREATOR PREFERENCES (from this creator's own feedback)\n${stated.map((p) => `- ${p.text}`).join("\n")}`);
  }
  if (tentative.length) {
    parts.push(`TENTATIVE PREFERENCES (inferred from choices repeated on other weddings)\n${tentative.map((p) => `- ${p.text}`).join("\n")}`);
  }
  if (local.project.length) parts.push(`INSTRUCTIONS FOR THIS WEDDING ONLY\n${local.project.map((t) => `- ${t}`).join("\n")}`);
  if (local.draft.length) parts.push(`INSTRUCTIONS FOR THIS DRAFT ONLY\n${local.draft.map((t) => `- ${t}`).join("\n")}`);
  return parts.length ? `${parts.join("\n\n")}\n\n${LEARNING_RULES}` : "";
}
