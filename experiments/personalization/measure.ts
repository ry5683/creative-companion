import type { AIProvider, AIRequest } from "@/lib/ai/provider";
import { MockProvider } from "@/lib/ai/mock";
import { createCreator } from "@/lib/creators";
import { creatorMetrics, getLearning, recordFeedback } from "@/lib/learning";
import { buildQuestionPrompt, knownFromEarlierShoots } from "@/lib/questions";
import { SIMILAR, similarity, suggestScope } from "@/lib/scope";
import { applyPatch, generateDraft } from "@/lib/service";
import { addPhoto, createProject, getProject } from "@/lib/store";
import type { FeedbackScope, Preference } from "@/lib/types";
import { placeholderPng } from "../learning-transfer/transfer";
import type { FictionalCreator } from "./creators";
import { HELD_OUT_SCOPES, PAIRS, SCOPES, type PairLabel } from "./labeled";
import { judgeMeaning } from "@/lib/meaning";

/**
 * The measurements behind the personalization plan's Phase 0 baseline.
 *
 * Everything here drives the app's real learning code (recordFeedback,
 * generateDraft, the question prompt) in whatever data folder CC_DATA_DIR
 * points at, so a run never touches the app's own data. Drafts in the
 * journey are written by the placeholder writer: these numbers are about
 * what the companion remembers and passes on, not how well it writes.
 * Writing quality is the separate, real-model voice check in voice.ts.
 *
 * Each measure takes the thing it tests as an argument (a matcher, a scope
 * guesser), so a proposed replacement can be scored the same way and
 * compared with today's.
 */

/* ------------------------------------------------------- matching pairs */

/** Decides how two instructions relate. Today's app can only say "same" or "different". */
export type Matcher = (a: string, b: string) => PairLabel | Promise<PairLabel>;

/** Today's behavior: shared meaningful words, 0.6 or more counts as the same (src/lib/scope.ts). */
export const wordOverlap: Matcher = (a, b) => (similarity(a, b) >= SIMILAR ? "same" : "different");

/** The proposed matcher: the app's meaning check (src/lib/meaning.ts), one pair at a time. */
export function meaningMatcher(provider: AIProvider): Matcher {
  return async (a, b) => {
    const judged = await judgeMeaning(b, [{ id: "earlier", text: a }], provider);
    if (!judged) return wordOverlap(a, b);
    return judged.same.length ? "same" : judged.conflicts.length ? "conflict" : "different";
  };
}

export interface PairScore {
  /** Paraphrases the matcher kept as one preference. */
  paraphrasesMerged: { hit: number; of: number };
  /** Conflicting or unrelated pairs the matcher wrongly treated as the same. */
  wrongMerges: { hit: number; of: number };
  /** Contradictions the matcher flagged as conflicts. */
  conflictsCaught: { hit: number; of: number };
  misses: { a: string; b: string; expected: PairLabel; got: PairLabel }[];
}

export async function scorePairs(match: Matcher = wordOverlap): Promise<PairScore> {
  const score: PairScore = {
    paraphrasesMerged: { hit: 0, of: 0 },
    wrongMerges: { hit: 0, of: 0 },
    conflictsCaught: { hit: 0, of: 0 },
    misses: [],
  };
  for (const [a, b, expected] of PAIRS) {
    const got = await match(a, b);
    if (expected === "same") {
      score.paraphrasesMerged.of += 1;
      if (got === "same") score.paraphrasesMerged.hit += 1;
    } else {
      score.wrongMerges.of += 1;
      if (got === "same") score.wrongMerges.hit += 1;
    }
    if (expected === "conflict") {
      score.conflictsCaught.of += 1;
      if (got === "conflict") score.conflictsCaught.hit += 1;
    }
    if (got !== expected) score.misses.push({ a, b, expected, got });
  }
  return score;
}

/* ------------------------------------------------------- scope guessing */

export type ScopeGuesser = (text: string) => FeedbackScope | Promise<FeedbackScope>;

/** Today's behavior: the regex guess in src/lib/scope.ts, as if said on a caption. */
export const regexScope: ScopeGuesser = (text) => suggestScope(text, "carousel").scope;

export interface ScopeScore {
  right: number;
  of: number;
  misses: { text: string; expected: FeedbackScope; got: FeedbackScope }[];
}

/** Scores filing on the labeled comments, or on the held-out ones that were never used to tune it. */
export async function scoreScopes(guess: ScopeGuesser = regexScope, set: "tuning" | "held-out" = "tuning"): Promise<ScopeScore> {
  const examples = set === "held-out" ? HELD_OUT_SCOPES : SCOPES;
  const score: ScopeScore = { right: 0, of: examples.length, misses: [] };
  for (const [text, expected] of examples) {
    const got = await guess(text);
    if (got === expected) score.right += 1;
    else score.misses.push({ text, expected, got });
  }
  return score;
}

/* ------------------------------------------------------------ journeys */

// Plain colored squares: a real model refuses broken images, and the notes carry the content.
const PHOTOS = [placeholderPng([196, 120, 120]), placeholderPng([120, 150, 196])];

/** Who each creator became in this run, and their four shoots. */
export interface JourneyRun {
  fixture: FictionalCreator;
  creatorId: string;
  shootIds: string[];
  /** Feedback event id → the concept it expressed. */
  conceptOf: Map<string, string>;
}

/** Creates the creator and their shoots, then says everything in their journey, in order, through the app's own code. */
export async function runJourney(fixture: FictionalCreator, writer: AIProvider = new MockProvider()): Promise<JourneyRun> {
  const creator = await createCreator({ name: fixture.name });
  const run: JourneyRun = { fixture, creatorId: creator.id, shootIds: [], conceptOf: new Map() };
  for (const [index, shoot] of fixture.shoots.entries()) {
    const project = await createProject(shoot.name, creator.id);
    await addPhoto(project.id, { bytes: PHOTOS[0], mimeType: "image/png", originalName: "first.png" });
    await addPhoto(project.id, { bytes: PHOTOS[1], mimeType: "image/png", originalName: "second.png" });
    await applyPatch(project.id, {
      details: [{ label: "Venue", value: shoot.venue }, ...(shoot.known ?? [])],
      notes: [{ text: shoot.note }],
    });
    await generateDraft(project.id, "narrative", { provider: writer });
    run.shootIds.push(project.id);
    for (const step of fixture.journey.filter((s) => s.shoot === index)) {
      if (step.kind !== "narrative" && !(await getProject(project.id))[step.kind]) {
        await generateDraft(project.id, step.kind, { provider: writer });
      }
      const { event } = await recordFeedback(project.id, {
        kind: step.kind,
        component: "whole",
        verdict: "comment",
        text: step.text,
        scope: step.scope,
      });
      run.conceptOf.set(event.id, step.concept);
    }
  }
  return run;
}

/** The style part of the prompt for one kind of draft on a shoot, exactly as the app sends it. */
export async function promptFor(projectId: string, kind: "carousel" | "blog"): Promise<string> {
  const seen: AIRequest[] = [];
  const mock = new MockProvider();
  const recording: AIProvider = {
    name: "recording",
    complete(request) {
      seen.push(request);
      return mock.complete(request);
    },
  };
  await generateDraft(projectId, kind, { provider: recording, force: true });
  return seen[0]?.user ?? "";
}

export interface JourneyScore {
  creator: string;
  /** Concepts said outright at least once (they should each become exactly one preference). */
  stated: number;
  /** Stated concepts saved as more than one preference. */
  duplicated: string[];
  /** Stated concepts with no preference at all. */
  lost: string[];
  /** Concepts never said outright, only fixed on 2 or more shoots: worth learning as a habit. */
  repeatedHabits: number;
  /** Those habits that became a preference. */
  habitsLearned: string[];
  /** Contradicting pairs where both were left active with nothing asking which wins. */
  conflictsUnsurfaced: string[];
  conflicts: number;
  /** Shoot-only instructions that reached another shoot's prompt. */
  shootOnlyLeaks: string[];
  /** Concepts meant for all writing that are missing from the blog prompt on the last shoot. */
  missingEverywhere: string[];
  everywhere: number;
  /** Repeated corrections per shoot: a correction matching one already given on an earlier shoot. */
  repeatedCorrectionsByShoot: number[];
  /** Facts confirmed on an earlier shoot at the same venue that the question prompt can see on the last shoot. */
  knownFactsVisible: { hit: number; of: number };
  /** Preference text from other creators found in this creator's prompts. */
  leaksFromOthers: string[];
  activePreferences: number;
}

function conceptsOf(preference: Preference, run: JourneyRun): Set<string> {
  return new Set(preference.evidence.map((e) => run.conceptOf.get(e.eventId)).filter((c): c is string => Boolean(c)));
}

/** Measures one creator after every creator's journey has run, so isolation can be checked against the others. */
export async function scoreJourney(run: JourneyRun, others: JourneyRun[]): Promise<JourneyScore> {
  const { fixture } = run;
  const learning = await getLearning(run.creatorId);
  const active = learning.preferences.filter((p) => p.status !== "retired");
  const byConcept = new Map<string, Preference[]>();
  for (const preference of active) {
    for (const concept of conceptsOf(preference, run)) byConcept.set(concept, [...(byConcept.get(concept) ?? []), preference]);
  }

  const stated = [...new Set(fixture.journey.filter((s) => s.scope === "creator").map((s) => s.concept))];
  // Never said outright, only fixed again and again on different shoots.
  const habits = [...new Set(fixture.journey.map((s) => s.concept))].filter((concept) => {
    const steps = fixture.journey.filter((s) => s.concept === concept);
    return steps.every((s) => s.scope === "draft") && new Set(steps.map((s) => s.shoot)).size >= 2;
  });

  const last = run.shootIds[run.shootIds.length - 1];
  const caption = await promptFor(last, "carousel");
  const blog = await promptFor(last, "blog");
  const lastPrompts = `${caption}\n${blog}`;

  const shootOnly = fixture.journey.filter((s) => s.scope === "project");
  const later = await Promise.all(run.shootIds.slice(1).map((id) => promptFor(id, "carousel")));
  const shootOnlyLeaks = shootOnly.filter((s) => later.some((p) => p.includes(s.text))).map((s) => s.concept);

  const missingEverywhere = fixture.everywhere.filter((concept) => {
    const preferences = byConcept.get(concept) ?? [];
    return preferences.length === 0 || !preferences.some((p) => blog.includes(p.text));
  });

  const conflictsUnsurfaced = fixture.conflicts
    .filter(([a, b]) => {
      const left = byConcept.get(a) ?? [];
      const right = byConcept.get(b) ?? [];
      const bothActive = left.some((p) => p.status === "active") && right.some((p) => p.status === "active");
      const asked = [...left, ...right].some((p) => (p.conflictsWith ?? []).some((id) => [...left, ...right].some((o) => o.id === id)));
      return bothActive && !asked;
    })
    .map(([a, b]) => `${a} vs ${b}`);

  const metrics = await creatorMetrics(run.creatorId);
  const repeatedCorrectionsByShoot = run.shootIds.map(
    (id) => metrics.shoots.find((s) => s.projectId === id)?.repeatedCorrections ?? 0,
  );

  const lastShoot = fixture.shoots[fixture.shoots.length - 1];
  const known = fixture.shoots
    .slice(0, -1)
    .filter((s) => s.venue === lastShoot.venue)
    .flatMap((s) => s.known ?? []);
  const lastProject = await getProject(last);
  const questionPrompt = buildQuestionPrompt(lastProject, await knownFromEarlierShoots(lastProject));
  const knownFactsVisible = { hit: known.filter((k) => questionPrompt.includes(k.value)).length, of: known.length };

  const otherTexts = (
    await Promise.all(others.map(async (o) => (await getLearning(o.creatorId)).preferences.map((p) => p.text)))
  ).flat();
  const ownTexts = new Set(active.map((p) => p.text));
  const leaksFromOthers = otherTexts.filter((t) => !ownTexts.has(t) && lastPrompts.includes(t));

  return {
    creator: fixture.name,
    stated: stated.length,
    duplicated: stated.filter((c) => (byConcept.get(c)?.length ?? 0) > 1),
    lost: stated.filter((c) => (byConcept.get(c)?.length ?? 0) === 0),
    repeatedHabits: habits.length,
    habitsLearned: habits.filter((c) => (byConcept.get(c)?.length ?? 0) > 0),
    conflictsUnsurfaced,
    conflicts: fixture.conflicts.length,
    shootOnlyLeaks,
    missingEverywhere,
    everywhere: fixture.everywhere.length,
    repeatedCorrectionsByShoot,
    knownFactsVisible,
    leaksFromOthers,
    activePreferences: active.length,
  };
}

/** Runs every creator's journey in the current data folder, then scores each. */
export async function measureJourneys(
  creators: FictionalCreator[],
  writer?: AIProvider,
): Promise<{ runs: JourneyRun[]; scores: JourneyScore[] }> {
  const runs: JourneyRun[] = [];
  for (const fixture of creators) runs.push(await runJourney(fixture, writer));
  const scores: JourneyScore[] = [];
  for (const run of runs) scores.push(await scoreJourney(run, runs.filter((r) => r !== run)));
  return { runs, scores };
}
