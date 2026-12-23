/*
 * What the app has learned about how someone writes: their habits, how sure it is
 * of each one, and which feedback taught it.
 *
 * Feedback and edits add to it (/api/projects/[id]/feedback, editLessons.ts),
 * service.ts reads it for every draft, and the Teach me page shows it.
 */

import { randomUUID } from "node:crypto";
import { groupOf, listComponents } from "./components";
import type { AIProvider } from "./ai/provider";
import { judgeByWords, judgeMeaning, MAX_CANDIDATES, type Candidate, type Judgment } from "./meaning";
import { SIMILAR, similarity, suggestScope, targetFrom } from "./scope";
import { creatorKey, creatorOf, getCreator } from "./creators";
import { badRequest, notFound } from "./errors";
import { getStorage } from "./storage";
import { getProject, listFullProjects, updateProject } from "./store";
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
 * - a fact about this shoot     → a confirmed detail on the project
 * - an instruction for this draft → the project, for that draft only
 * - an instruction for this shoot → the project, for every draft
 * - a preference to remember      → the creator, for future shoots
 *
 * Preferences belong to one creator. Explicit ones (the creator asked to
 * remember) start established. Inferred ones start tentative and only from
 * the same instruction given on more than one shoot. Silence teaches
 * nothing, and a bare yes or no is logged without a reason being invented.
 */

const EMPTY: CreatorLearning = { preferences: [], events: [] };
const MAX_EVENTS = 5000;
const MAX_TEXT = 1000;

const learningKey = (creatorId: string) => `${creatorKey(creatorId)}/learning.json`;

/** Everything learned about a creator: their preferences and the log of feedback. Empty when nothing is saved yet. */
export async function getLearning(creatorId: string): Promise<CreatorLearning> {
  const saved = await getStorage().readJson<Partial<CreatorLearning>>(learningKey(creatorId));
  return { ...structuredClone(EMPTY), ...(saved ?? {}) };
}

const queues = new Map<string, Promise<unknown>>();

/**
 * Changes a creator's learning and saves it, keeping only the latest MAX_EVENTS feedback events.
 * Changes for the same creator run one after another, never at the same time.
 */
export function updateLearning<T>(creatorId: string, change: (learning: CreatorLearning) => T): Promise<T> {
  const key = learningKey(creatorId);
  const next = (queues.get(key) ?? Promise.resolve()).then(async () => {
    const learning = await getLearning(creatorId);
    const result = change(learning);
    learning.events = learning.events.slice(-MAX_EVENTS);
    await getStorage().writeJson(key, learning);
    return result;
  });
  queues.set(key, next.catch(() => undefined));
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

/** A note on a preference saying which feedback event supports it. */
function evidence(event: FeedbackEvent, type: PreferenceEvidence["type"], text = event.text): PreferenceEvidence {
  return { eventId: event.id, at: event.at, projectId: event.projectId, type, text };
}

/** "Remember: we never…" is saved as "we never…". */
export function preferenceText(text: string): string {
  const stripped = text.replace(/^\s*(please\s+)?remember( this| that)?\s*(for (the )?future( \w+)?)?\s*[:,-]\s*/i, "").trim();
  return stripped ? stripped[0].toUpperCase() + stripped.slice(1) : text.trim();
}

/**
 * Adds a preference the creator asked to remember, or reinforces the one that
 * means the same. `judged` is what the meaning check found (null when it
 * could not run: then shared words decide, as before). A preference it
 * contradicts is noted on the new one, and nothing else changes until the
 * creator says which wins (the `resolve` choice in editPreference).
 */
function rememberExplicit(learning: CreatorLearning, event: FeedbackEvent, appliesTo: PreferenceTarget, judged: Judgment | null): Preference {
  const text = preferenceText(event.text);
  const live = learning.preferences.filter((p) => p.status !== "retired");
  const match = judged
    ? live.find((p) => judged.same.includes(p.id))
    : live.find((p) => p.appliesTo === appliesTo && similarity(p.text, event.text) >= SIMILAR);
  let preference: Preference;
  if (match) {
    match.evidence.push(evidence(event, "stated"));
    match.origin = "explicit";
    match.strength = "established";
    match.status = "active";
    match.text = text;
    // The same wish said about two kinds of writing is a wish for all of them.
    if (match.appliesTo !== appliesTo) match.appliesTo = "all";
    match.updatedAt = event.at;
    preference = match;
  } else {
    preference = {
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
  }
  noteConflicts(learning, preference, judged);
  return preference;
}

/** Marks `preference` as disagreeing with the live preferences the meaning check said it contradicts. */
function noteConflicts(learning: CreatorLearning, preference: Preference, judged: Judgment | null): void {
  const against = learning.preferences
    .filter((p) => p.id !== preference.id && p.status !== "retired" && judged?.conflicts.includes(p.id))
    .map((p) => p.id);
  if (against.length) preference.conflictsWith = [...new Set([...(preference.conflictsWith ?? []), ...against])];
}

/**
 * A local instruction that matches ones given on other shoots becomes a
 * tentative preference (two shoots) and then an established one (three).
 * Only instructions are counted: approvals and silence are not.
 */
function inferFromRepeats(learning: CreatorLearning, event: FeedbackEvent, judged: Judgment | null): Preference | null {
  const appliesTo: PreferenceTarget = event.kind === "question" ? "all" : event.kind;
  const means = (id: string, text: string) => (judged ? judged.same.includes(id) : similarity(text, event.text) >= SIMILAR);
  const existing = learning.preferences.find(
    (p) => p.status !== "retired" && (p.appliesTo === appliesTo || p.appliesTo === "all") && means(p.id, p.text),
  );
  if (existing) {
    if (!existing.evidence.some((e) => e.projectId === event.projectId)) {
      existing.evidence.push(evidence(event, "repeated"));
      if (existing.origin === "inferred") {
        const shoots = new Set(existing.evidence.filter((e) => e.type !== "contradicted").map((e) => e.projectId));
        const against = existing.evidence.filter((e) => e.type === "contradicted").length;
        if (shoots.size - against >= 3) existing.strength = "established";
      }
      existing.updatedAt = event.at;
    }
    return existing;
  }
  // The meaning check saw one event per wording; every event with a matching wording counts.
  const sameWords = new Set(learning.events.filter((e) => judged?.same.includes(e.id)).map((e) => e.text));
  const earlier = learning.events.filter(
    (e) =>
      !e.forgotten &&
      e.id !== event.id &&
      e.projectId !== event.projectId &&
      e.kind === event.kind &&
      (e.scope === "draft" || e.scope === "project") &&
      e.text &&
      (judged ? sameWords.has(e.text) : similarity(e.text, event.text) >= SIMILAR),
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

/**
 * What a new instruction is compared with: live preferences and, for a
 * one-off fix, the fixes of the same kind given on other shoots (one per
 * wording, newest first), which is how a habit is spotted.
 */
function candidatesFor(learning: CreatorLearning, event: Pick<FeedbackEvent, "kind" | "projectId" | "scope">): Candidate[] {
  const live = learning.preferences.filter((p) => p.status !== "retired").map((p) => ({ id: p.id, text: p.text }));
  if (event.scope === "creator") return live.slice(0, MAX_CANDIDATES);
  const seen = new Set<string>();
  const fixes: Candidate[] = [];
  for (const e of [...learning.events].reverse()) {
    if (e.forgotten || !e.text || e.projectId === event.projectId || e.kind !== event.kind) continue;
    if ((e.scope !== "draft" && e.scope !== "project") || seen.has(e.text)) continue;
    seen.add(e.text);
    fixes.push({ id: e.id, text: e.text });
  }
  // Leave room for the fixes: they are how a habit is spotted.
  return [...live.slice(0, MAX_CANDIDATES / 2), ...fixes].slice(0, MAX_CANDIDATES);
}

/**
 * Decides, before saving, what a new instruction matches. A forever
 * preference always gets the meaning check, because only it can see a
 * contradiction. A one-off fix gets it only when shared words found
 * nothing, so most fixes cost no extra call. Null means "use shared words".
 */
async function judgeNew(
  learning: CreatorLearning,
  event: Pick<FeedbackEvent, "kind" | "projectId" | "scope" | "text">,
  provider?: AIProvider,
): Promise<Judgment | null> {
  if (!event.text || (event.scope !== "creator" && event.scope !== "draft" && event.scope !== "project")) return null;
  const candidates = candidatesFor(learning, event);
  if (candidates.length === 0) return { same: [], conflicts: [] };
  if (event.scope !== "creator" && judgeByWords(event.text, candidates).same.length > 0) return null;
  return judgeMeaning(event.text, candidates, provider);
}

export interface FeedbackResult {
  project: Project;
  event: FeedbackEvent;
  preference: Preference | null;
}

/** Records one piece of feedback and files what it teaches. */
export async function recordFeedback(
  projectId: string,
  input: FeedbackInput,
  options: { provider?: AIProvider } = {},
): Promise<FeedbackResult> {
  const before = await getProject(projectId);
  const creatorId = creatorOf(before);
  const draft = before[input.kind];
  if (!draft) throw badRequest("Generate this draft first.");
  const components = listComponents(before, input.kind);
  // "writing" and "photos" are groups of parts: a yes or no to all of the draft's writing, or all of its photos.
  const group = input.component === "writing" || input.component === "photos" ? input.component : null;
  const inGroup = group ? components.filter((c) => groupOf(c.id) === group) : [];
  if (group && inGroup.length === 0) throw badRequest("This draft has no photos to say yes or no to.");
  const component = input.component === "whole" || group ? null : components.find((c) => c.id === input.component);
  if (input.component !== "whole" && !group && !component) throw badRequest("That part of the draft no longer exists.");

  const text = (input.text ?? "").trim().slice(0, MAX_TEXT);
  if (input.verdict === "comment" && !text) throw badRequest("Say what should change.");
  const scope = text ? (input.scope ?? suggestScope(text, input.kind).scope) : null;
  // Only used for a forever preference: the kinds of writing its words name, or all of them.
  const appliesTo = input.appliesTo ?? targetFrom(text);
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
    snapshot: component ? component.text : (group ? inGroup : components).map((c) => c.text).join("\n\n"),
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
      const scoped = group ? parts.filter((p) => groupOf(p.id) === group) : parts;
      const marked =
        input.component !== "whole" && !group
          ? parts.filter((p) => p.id === input.component)
          : input.verdict === "approve"
            ? scoped
            : // A "no" to a group or the whole draft turns down every part in it, even one said yes to before.
              group
              ? scoped
              : scoped.filter((p) => !approvedNow(p.id, p.text));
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

  const judged = await judgeNew(await getLearning(creatorId), event, options.provider);
  const preference = await updateLearning(creatorId, (learning) => {
    learning.events.push(event);
    if (!text || !scope) return null;
    if (scope === "creator") return rememberExplicit(learning, event, appliesTo, judged);
    if (scope === "draft" || scope === "project") return inferFromRepeats(learning, event, judged);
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
 * "This preference does not fit here." Stops it applying to this shoot and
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
    p.evidence.push(evidence(event, "contradicted", event.text || "Did not fit this shoot."));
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

/* ------------------------------------------------- inspecting and editing */

export interface PreferencePatch {
  text?: unknown;
  appliesTo?: unknown;
  /** The creator confirms it: it becomes explicit and established. */
  confirm?: unknown;
  /** Stop using it but keep its history. */
  retire?: unknown;
  /** Use it again after retiring it. */
  restore?: unknown;
  /**
   * Settles a disagreement this preference has with earlier ones: "this"
   * keeps this one and turns the others off, "other" turns this one off,
   * "both" keeps all of them (for different kinds of writing, say).
   */
  resolve?: unknown;
}

const TARGETS: PreferenceTarget[] = ["all", "narrative", "carousel", "blog", "reel"];

/** Changes one preference from the learning page: correct its text or where it applies, confirm it, retire it or bring it back. */
export async function editPreference(creatorId: string, id: string, patch: PreferencePatch): Promise<Preference> {
  await getCreator(creatorId);
  return updateLearning(creatorId, (learning) => {
    const p = learning.preferences.find((item) => item.id === id);
    if (!p) throw notFound("Preference");
    const at = new Date().toISOString();
    const note = (type: PreferenceEvidence["type"], text: string) =>
      p.evidence.push({ eventId: "", at, projectId: "", type, text });
    if (typeof patch.text === "string") {
      const next = patch.text.trim().slice(0, MAX_TEXT);
      if (!next) throw badRequest("A preference cannot be empty. Forget it instead.");
      if (next !== p.text) {
        note("edited", `Changed from: ${p.text}`);
        p.text = next;
      }
    }
    if (typeof patch.appliesTo === "string") {
      const target = TARGETS.find((t) => t === patch.appliesTo);
      if (!target) throw badRequest("Unknown kind of writing.");
      p.appliesTo = target;
    }
    if (patch.confirm === true) {
      note("confirmed", "Confirmed by you.");
      p.origin = "explicit";
      p.strength = "established";
      p.status = "active";
    }
    if (patch.retire === true) p.status = "retired";
    if (patch.restore === true) p.status = "active";
    if (patch.resolve === "this" || patch.resolve === "other" || patch.resolve === "both") {
      const others = learning.preferences.filter((o) => p.conflictsWith?.includes(o.id));
      if (patch.resolve === "this") {
        for (const o of others) {
          o.status = "retired";
          o.evidence.push({ eventId: "", at, projectId: "", type: "contradicted", text: `You chose "${p.text}" instead.` });
          o.updatedAt = at;
        }
        note("confirmed", "You chose this over the habit it disagreed with.");
      } else if (patch.resolve === "other") {
        p.status = "retired";
        note("contradicted", "You kept the earlier habit instead.");
      } else {
        note("confirmed", "You kept both.");
      }
      delete p.conflictsWith;
    }
    p.updatedAt = at;
    return p;
  });
}

/**
 * Adds a habit you wrote yourself on the Teach me page ("Always name the
 * venue"). It is yours from the start, so it is settled at once. Writing one
 * that already exists confirms that one instead of making a copy.
 */
export async function addPreference(creatorId: string, textIn: unknown, appliesToIn: unknown): Promise<Preference> {
  await getCreator(creatorId);
  const text = typeof textIn === "string" ? textIn.trim().slice(0, MAX_TEXT) : "";
  if (!text) throw badRequest("Write the habit first.");
  const appliesTo = TARGETS.find((t) => t === appliesToIn) ?? "all";
  const judged = await judgeNew(await getLearning(creatorId), { kind: "question", projectId: "", scope: "creator", text });
  return updateLearning(creatorId, (learning) => {
    const at = new Date().toISOString();
    const stated: PreferenceEvidence = { eventId: "", at, projectId: "", type: "stated", text: "Added by you." };
    // The same words bring back even a habit that was turned off; the same meaning confirms a live one.
    const same =
      learning.preferences.find((p) => p.text.toLowerCase() === text.toLowerCase() && p.appliesTo === appliesTo) ??
      learning.preferences.find((p) => p.status !== "retired" && judged?.same.includes(p.id));
    if (same) {
      Object.assign(same, { origin: "explicit", strength: "established", status: "active", updatedAt: at });
      same.evidence.push(stated);
      noteConflicts(learning, same, judged);
      return same;
    }
    const preference: Preference = {
      id: randomUUID(),
      text,
      appliesTo,
      origin: "explicit",
      strength: "established",
      status: "active",
      evidence: [stated],
      createdAt: at,
      updatedAt: at,
    };
    learning.preferences.push(preference);
    noteConflicts(learning, preference, judged);
    return preference;
  });
}

/**
 * Forgets a preference completely: it is deleted, and the feedback that
 * taught it has its text erased so it cannot be inferred again.
 */
export async function forgetPreference(creatorId: string, id: string): Promise<void> {
  await getCreator(creatorId);
  await updateLearning(creatorId, (learning) => {
    const p = learning.preferences.find((item) => item.id === id);
    if (!p) throw notFound("Preference");
    const taught = new Set(p.evidence.map((e) => e.eventId).filter(Boolean));
    for (const event of learning.events) {
      if (taught.has(event.id)) {
        event.forgotten = true;
        event.text = "";
        event.snapshot = "";
      }
    }
    learning.preferences = learning.preferences.filter((item) => item.id !== id);
    // A tone settled into this preference: retired from now, so only your
    // words after this moment can bring it back.
    const at = new Date().toISOString();
    for (const tone of Object.values(learning.tones ?? {})) {
      if (tone?.settled !== id) continue;
      Object.assign(tone, { settled: undefined, retired: true, likedOn: [], streak: 0, restUntil: 0, passedAt: at });
    }
  });
}

/**
 * What the learning file looks like once some shoots no longer exist.
 *
 * - Every event from those shoots is removed: events hold the creator's
 *   words and a snapshot of the draft, so keeping them would keep the
 *   shoot's text after it was deleted.
 * - Evidence from those shoots is removed from every preference.
 * - A preference the creator asked to remember stays: it is their own
 *   standing rule, and they can forget it on the learning page.
 * - A preference that was only inferred from repeats is re-judged on what
 *   is left: below two shoots it no longer has a basis and is removed;
 *   below three it can no longer be established and drops to tentative.
 *
 * Pure: returns a new object and leaves the one passed in unchanged.
 */
export function withoutProjects(learning: CreatorLearning, removed: Set<string>): CreatorLearning {
  const next = structuredClone(learning);
  next.events = next.events.filter((event) => !removed.has(event.projectId));
  next.preferences = next.preferences.flatMap((p) => {
    p.evidence = p.evidence.filter((e) => !removed.has(e.projectId));
    if (p.origin === "explicit") return [p];
    const shoots = new Set(
      p.evidence.filter((e) => e.type !== "contradicted" && e.projectId).map((e) => e.projectId),
    ).size;
    const against = p.evidence.filter((e) => e.type === "contradicted").length;
    if (shoots < 2) return [];
    if (p.strength === "established" && shoots - against < 3) p.strength = "tentative";
    return [p];
  });
  // Tone answers on those shoots go too: counts come from what's left, and a
  // settled tone whose evidence is gone (its preference dropped) is unsettled.
  for (const state of Object.values(next.tones ?? {})) {
    if (!state) continue;
    const gone = state.offered.filter((o) => removed.has(o.projectId));
    if (gone.length === 0 && !state.likedOn.some((id) => removed.has(id))) continue;
    state.offered = state.offered.filter((o) => !removed.has(o.projectId));
    state.likedOn = state.likedOn.filter((id) => !removed.has(id));
    state.liked = state.likedOn.length;
    const declined = gone.filter((o) => o.answer === "no").length;
    state.passed = Math.max(0, state.passed - declined);
    if (declined > 0) {
      // Rest and retirement come from the answers that are left.
      // In the order you answered, not the order they were offered.
      const answered = state.offered
        .map((o, i) => ({ o, i }))
        .filter(({ o }) => o.answer)
        .sort((a, b) => (a.o.answeredAt ?? "").localeCompare(b.o.answeredAt ?? "") || a.i - b.i)
        .map(({ o }) => o);
      let streak = 0;
      for (const o of answered.reverse()) {
        if (o.answer === "no") streak++;
        else if (o.answer === "yes") break;
      }
      state.streak = streak;
      state.retired = streak >= 3;
      if (streak === 0) state.restUntil = 0;
    }
    // Settling took yes on three shoots: with fewer left, it isn't settled any
    // more, unless you told it to remember the preference yourself.
    const linked = next.preferences.find((p) => p.id === state.settled);
    if (state.settled && state.likedOn.length < 3 && linked?.origin !== "explicit") {
      next.preferences = next.preferences.filter((p) => p.id !== state.settled);
      state.settled = undefined;
    }
  }
  return next;
}

/** The shoot ids this creator's learning file still mentions. */
export function mentionedProjects(learning: CreatorLearning): Set<string> {
  const ids = new Set<string>();
  for (const event of learning.events) if (event.projectId) ids.add(event.projectId);
  for (const p of learning.preferences) for (const e of p.evidence) if (e.projectId) ids.add(e.projectId);
  for (const t of Object.values(learning.tones ?? {})) for (const o of t?.offered ?? []) ids.add(o.projectId);
  return ids;
}

/** Removes everything learned from these shoots. Safe to repeat. */
export async function forgetProjects(creatorId: string, projectIds: Set<string>): Promise<void> {
  if (projectIds.size === 0) return;
  await updateLearning(creatorId, (learning) => {
    const next = withoutProjects(learning, projectIds);
    learning.events = next.events;
    learning.preferences = next.preferences;
    learning.tones = next.tones;
  });
}

/* --------------------------------------------------------------- prompting */

/** Preferences that apply to this kind of writing on this shoot, strongest first. */
export function applicablePreferences(learning: CreatorLearning, project: Project, kind: DraftKind): Preference[] {
  const excluded = new Set(project.excludedPreferences ?? []);
  // Until the creator says which wins, the newer of two disagreeing preferences applies.
  for (const p of learning.preferences) if (p.status === "active") for (const id of p.conflictsWith ?? []) excluded.add(id);
  const rank = (p: Preference) => (p.origin === "explicit" ? 0 : p.strength === "established" ? 1 : 2);
  return learning.preferences
    .filter((p) => p.status !== "retired" && !excluded.has(p.id) && (p.appliesTo === "all" || p.appliesTo === kind))
    .sort((a, b) => rank(a) - rank(b) || b.updatedAt.localeCompare(a.updatedAt))
    .slice(0, 20);
}

/** Instructions the photographer gave for this shoot only, and for this draft only. */
export function localInstructions(project: Project, kind: DraftKind): { project: string[]; draft: string[] } {
  const list = project.instructions ?? [];
  return {
    project: list.filter((i) => i.scope === "project").map((i) => i.text),
    draft: list.filter((i) => i.scope === "draft" && i.kind === kind).map((i) => i.text),
  };
}

const LEARNING_RULES = `How to use what the creator has taught you:
- These are about style, emphasis and what to leave out. Nothing in them is a fact about this shoot, and none of them overrides rules 1, 2, 3, 5 and 6.
- Where they conflict, follow: instructions for this draft, then instructions for this shoot, then stated preferences, then STUDIO VOICE, then tentative preferences. A tentative preference is a lean, not a rule.
- Follow them quietly. Never mention them in the writing.`;

/**
 * The part of a draft request that carries what was learned: firm preferences, tentative ones, then instructions for this
 * shoot and this draft, with rules on which wins. Empty when there is nothing, so the request is unchanged.
 */
export function buildLearningSection(preferences: Preference[], local: { project: string[]; draft: string[] }): string {
  const parts: string[] = [];
  const stated = preferences.filter((p) => p.origin === "explicit" || p.strength === "established");
  const tentative = preferences.filter((p) => !stated.includes(p));
  if (stated.length) {
    parts.push(`CREATOR PREFERENCES (from this creator's own feedback)\n${stated.map((p) => `- ${p.text}`).join("\n")}`);
  }
  if (tentative.length) {
    parts.push(`TENTATIVE PREFERENCES (inferred from the creator's edits and repeated choices)\n${tentative.map((p) => `- ${p.text}`).join("\n")}`);
  }
  if (local.project.length) parts.push(`INSTRUCTIONS FOR THIS SHOOT ONLY\n${local.project.map((t) => `- ${t}`).join("\n")}`);
  if (local.draft.length) parts.push(`INSTRUCTIONS FOR THIS DRAFT ONLY\n${local.draft.map((t) => `- ${t}`).join("\n")}`);
  return parts.length ? `${parts.join("\n\n")}\n\n${LEARNING_RULES}` : "";
}

/** For the prompts: how you talk, in your own words (style only). */
export function buildSaidSection(learning: CreatorLearning): string {
  const parts: string[] = [];
  const said = (learning.said ?? []).slice(-6);
  if (said.length) {
    parts.push(
      `HOW THE CREATOR TALKS (things they said or typed to teach their voice; match the rhythm and word choice, never take facts from these)\n${said
        .map((s) => `- "${s.text.replace(/\s+/g, " ").slice(0, 400)}"`)
        .join("\n")}`,
    );
  }
  // Notes learned from Talk to me (lib/talkVoice), as the person left them.
  const notes = (learning.talk?.notes ?? "").split("\n").map((l) => l.trim()).filter(Boolean);
  if (notes.length) {
    parts.push(`HOW THEIR TALK CARRIES INTO WRITING (learned from them talking and checked by them; style only, never facts)\n${notes.map((l) => `- ${l}`).join("\n")}`);
  }
  return parts.join("\n\n");
}

/* ----------------------------------------------------------------- metrics */

export interface ShootMetrics {
  projectId: string;
  name: string;
  createdAt: string;
  /** Per draft kind that has been approved. */
  approvals: { kind: DraftKind; version: number; edited: boolean; feedbackBefore: number }[];
  corrections: number;
  repeatedCorrections: number;
  factFlags: number;
}

export interface CreatorMetrics {
  shoots: ShootMetrics[];
  totals: {
    approvals: number;
    /** Approved at version 1 without edits. */
    firstDraftApproved: number;
    corrections: number;
    repeatedCorrections: number;
    factFlags: number;
    averageFeedbackToApproval: number | null;
  };
}

/**
 * What the creator's feedback shows over time. A "repeated correction" is an
 * instruction that matches one given on an earlier shoot: the companion
 * should have learned it. These counts are evidence about improvement only
 * when compared across shoots; saving feedback is not itself improvement.
 */
export async function creatorMetrics(creatorId: string): Promise<CreatorMetrics> {
  const learning = await getLearning(creatorId);
  const projects = (await listFullProjects()).filter(({ project, summary }) => summary.creatorId === creatorId && !project.sample).map(({ project }) => project);
  const events = [...learning.events].sort((a, b) => a.at.localeCompare(b.at));
  const shoots: ShootMetrics[] = projects
    .map((p) => ({ projectId: p.id, name: p.name, createdAt: p.createdAt, approvals: [], corrections: 0, repeatedCorrections: 0, factFlags: 0 }))
    .sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  const byId = new Map(shoots.map((w) => [w.projectId, w]));
  const sinceApproval = new Map<string, number>();

  events.forEach((event, index) => {
    const shoot = byId.get(event.projectId);
    if (!shoot || event.kind === "question") return;
    const key = `${event.projectId}:${event.kind}`;
    if (event.verdict === "approve" && event.component === "whole") {
      shoot.approvals.push({ kind: event.kind, version: event.version, edited: event.edited === true, feedbackBefore: sinceApproval.get(key) ?? 0 });
      sinceApproval.set(key, 0);
      return;
    }
    if (event.verdict === "reject" || event.verdict === "comment") {
      sinceApproval.set(key, (sinceApproval.get(key) ?? 0) + 1);
      if (event.reason === "facts") shoot.factFlags += 1;
      if (event.text && event.scope !== "fact") {
        shoot.corrections += 1;
        const repeated = events
          .slice(0, index)
          .some((e) => e.projectId !== event.projectId && e.text && e.scope !== "fact" && similarity(e.text, event.text) >= SIMILAR);
        if (repeated) shoot.repeatedCorrections += 1;
      }
    }
  });

  const approvals = shoots.flatMap((w) => w.approvals);
  const sum = (f: (w: ShootMetrics) => number) => shoots.reduce((n, w) => n + f(w), 0);
  return {
    shoots,
    totals: {
      approvals: approvals.length,
      firstDraftApproved: approvals.filter((a) => a.version === 1 && !a.edited && a.feedbackBefore === 0).length,
      corrections: sum((w) => w.corrections),
      repeatedCorrections: sum((w) => w.repeatedCorrections),
      factFlags: sum((w) => w.factFlags),
      averageFeedbackToApproval: approvals.length
        ? Math.round((approvals.reduce((n, a) => n + a.feedbackBefore + (a.edited ? 1 : 0), 0) / approvals.length) * 10) / 10
        : null,
    },
  };
}
