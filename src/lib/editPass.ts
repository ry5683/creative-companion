import type { AIProvider } from "./ai/provider";
import { listComponents, splitParagraphs, splitSections } from "./components";
import { SYSTEM_PROMPT, buildContext } from "./prompts";
import { parseJson } from "./service";
import type { DraftKind, Preference, Project } from "./types";

/**
 * Stage 2 of drafting: an editor applies the creator's learned preferences
 * to a draft that was written without them, changing as little as possible.
 *
 * Blind runs found that putting preferences into the drafting prompt made
 * the writing stiff. Here the draft is written naturally first, and only the
 * parts that break a preference are touched.
 *
 * An editor should cut, reorder and swap words, not add content. A guard in
 * code enforces that: an edited part that brings in a new name, or more than
 * one new meaningful word, is thrown away and the original part is kept.
 */

/* ------------------------------------------------------------ the guard */

const STOP = new Set(
  `a an and are as at be been but by did do does for from had has have he her hers him his i if in into is it its
  me my no not of on or our ours she so than that the their theirs them then there these they this those to too
  us was we were what when where which while who whom why will with would you your yours just only also very
  all any each every both some more most much many one two first last again still even ever never once here
  out up down off over under about after before through until while who's it's that's there's they're we're
  i'm you're he's she's isn't wasn't weren't don't didn't doesn't can't couldn't won't wouldn't`.split(/\s+/),
);

/** Rough word stem, enough to treat "rings" and "ring", "argued" and "argue" as the same word. */
function stem(word: string): string {
  return word
    .toLowerCase()
    .replace(/['’]s$/, "")
    .replace(/(ies)$/, "y")
    .replace(/(ing|ed|es|s)$/, "");
}

function wordsOf(text: string): string[] {
  return [...text.normalize("NFC").matchAll(/[\p{L}\p{N}'’]+/gu)].map((m) => m[0]);
}

export interface GuardResult {
  ok: boolean;
  /** Names (capitalised mid-sentence) that appear nowhere in the source. */
  newNames: string[];
  /** Meaningful words that appear nowhere in the source. */
  newWords: string[];
}

/**
 * Checks an edited part against everything the editor was allowed to draw
 * on: the original part, the rest of the draft, the project's facts and the
 * preferences themselves.
 */
export function guardEdit(edited: string, source: string): GuardResult {
  const known = new Set(wordsOf(source).map(stem));
  const newNames = new Set<string>();
  const newWords = new Set<string>();
  // A capital that does not follow a sentence end marks a name.
  for (const match of edited.matchAll(/(^|[.!?]\s+|\n\s*|[:;,(]\s*|\s)([\p{Lu}][\p{L}'’]+)/gu)) {
    const atSentenceStart = /^$|[.!?]\s+$|\n\s*$/.test(match[1]);
    const word = match[2];
    if (!atSentenceStart && !known.has(stem(word))) newNames.add(word);
  }
  for (const word of wordsOf(edited)) {
    const s = stem(word);
    if (word.length < 3 || STOP.has(word.toLowerCase()) || known.has(s)) continue;
    if (!newNames.has(word)) newWords.add(word.toLowerCase());
  }
  return { ok: newNames.size === 0 && newWords.size <= 1, newNames: [...newNames], newWords: [...newWords] };
}

/* ------------------------------------------------------------ the prompt */

export function buildEditPrompt(project: Project, kind: DraftKind, preferences: Preference[]): string {
  const parts = listComponents(project, kind).map((part) => {
    if (part.id !== "slides" || !project.carousel) return `[${part.id}] ${part.label}\n${part.text}`;
    // Slides: the editor may change captions only, never which photo a slide uses.
    const captions = project.carousel.slides.map((s, i) => `${i + 1}. ${s.caption}`).join("\n");
    return `[slides] Slide captions (${project.carousel.slides.length}, in order)\n${captions}`;
  });
  const narrative = kind === "narrative" ? "" : `APPROVED NARRATIVE (approved by the photographer)\n${project.narrative?.text ?? ""}\n\n`;
  return `${buildContext(project)}

${narrative}DRAFT (in parts)
${parts.join("\n\n")}

CREATOR PREFERENCES (from this creator's own feedback on earlier weddings)
${preferences.map((p, i) => `${i + 1}. ${p.text}`).join("\n")}

TASK
You are this studio's editor. The draft above was written without the preferences. Make it follow them with the fewest possible changes.
- Change a part only if it breaks a preference. Leave every other part out of your reply.
- In a part you change, keep the writer's words, rhythm and details wherever the preference allows. Do not rewrite for style or tidy anything the preferences do not ask about.
- You may cut, reorder and swap words. Do not add anything: no new facts, details, jokes, asides, opinions or feelings.
- A blog section keeps its "## " heading line.
- For "slides", return every caption, in order, as a list of strings. You cannot change which photos are used.
- In "applied", list the numbers of the preferences each changed part now follows.

FORMAT
{"revisions":{"p2":"..."},"applied":{"p2":[1]}}
or {"revisions":{},"applied":{}} when nothing needs to change.`;
}

/* ------------------------------------------------------------- the pass */

export interface EditReport {
  /** Parts the editor changed and the guard accepted. */
  changed: string[];
  /** Preference ids applied, per changed part. */
  applied: Record<string, string[]>;
  /** Parts whose edit the guard threw away, with what it would have added. */
  rejected: { part: string; newNames: string[]; newWords: string[] }[];
  /** True when the editor's reply could not be used; the draft is unchanged. */
  failed: boolean;
  /** Each changed part as it was before the edit, to see and measure the change. */
  before: Record<string, string>;
}

/** The source the guard checks against: the whole draft, the facts and the preferences. */
function guardSource(project: Project, kind: DraftKind, preferences: Preference[]): string {
  return [
    buildContext(project),
    kind === "narrative" ? "" : (project.narrative?.text ?? ""),
    listComponents(project, kind)
      .map((c) => c.text)
      .join("\n"),
    preferences.map((p) => p.text).join("\n"),
  ].join("\n");
}

/**
 * Edits a draft that has just been written. Returns the project with the
 * edited draft (not saved) and a report. With no applicable preferences,
 * no request is made.
 */
export async function editDraft(
  project: Project,
  kind: DraftKind,
  preferences: Preference[],
  provider: AIProvider,
  options: { onUsage?: Parameters<AIProvider["complete"]>[0]["onUsage"] } = {},
): Promise<{ project: Project; report: EditReport }> {
  const report: EditReport = { changed: [], applied: {}, rejected: [], failed: false, before: {} };
  const relevant = preferences.filter((p) => p.appliesTo === "all" || p.appliesTo === kind);
  const parts = listComponents(project, kind);
  if (relevant.length === 0 || parts.length === 0 || !project[kind]) return { project, report };

  let reply: Record<string, unknown>;
  try {
    const raw = await provider.complete({
      kind,
      system: SYSTEM_PROMPT,
      user: buildEditPrompt(project, kind, relevant),
      images: [],
      project,
      narrative: project.narrative?.text,
      revise: parts.map((p) => p.id),
      effort: "low",
      onUsage: options.onUsage,
    });
    reply = parseJson(raw);
  } catch {
    // An editor that fails leaves the natural draft as it was.
    report.failed = true;
    return { project, report };
  }

  const revisions = (reply.revisions ?? {}) as Record<string, unknown>;
  const appliedRaw = (reply.applied ?? {}) as Record<string, unknown>;
  const source = guardSource(project, kind, relevant);
  const next = structuredClone(project);
  const accepted = new Map<string, string | string[]>();

  for (const part of parts) {
    const value = revisions[part.id];
    if (part.id === "slides") {
      const slides = project.carousel?.slides ?? [];
      if (!Array.isArray(value) || value.length !== slides.length || !value.every((v) => typeof v === "string")) continue;
      const captions = value.map((v) => (v as string).trim());
      if (captions.every((c, i) => c === slides[i].caption)) continue;
      const guard = guardEdit(captions.join("\n"), source);
      if (!guard.ok) report.rejected.push({ part: part.id, newNames: guard.newNames, newWords: guard.newWords });
      else accepted.set(part.id, captions);
      continue;
    }
    if (typeof value !== "string" || !value.trim() || value.trim() === part.text) continue;
    const guard = guardEdit(value.trim(), source);
    if (!guard.ok) report.rejected.push({ part: part.id, newNames: guard.newNames, newWords: guard.newWords });
    else accepted.set(part.id, value.trim());
  }

  const text = (id: string, old: string) => (accepted.has(id) ? (accepted.get(id) as string) : old);
  if (kind === "narrative" && next.narrative) {
    const old = splitParagraphs(next.narrative.text);
    const basis = new Map(next.narrative.generated.paragraphs.map((p) => [p.text, p.basis]));
    const paragraphs = old.map((t, i) => {
      const value = text(`p${i + 1}`, t);
      return { text: value, basis: basis.get(t) ?? [] };
    });
    const joined = paragraphs.map((p) => p.text).join("\n\n");
    next.narrative.text = joined;
    next.narrative.generated = { text: joined, paragraphs };
  } else if (kind === "blog" && next.blog) {
    next.blog.title = text("title", next.blog.title);
    next.blog.body = splitSections(next.blog.body)
      .map((section, i) => text(`s${i + 1}`, section))
      .join("\n\n");
    next.blog.generated = { title: next.blog.title, body: next.blog.body };
  } else if (kind === "carousel" && next.carousel) {
    const c = next.carousel;
    c.concept = text("concept", c.concept);
    c.postCaption = text("postCaption", c.postCaption);
    const captions = accepted.get("slides");
    if (Array.isArray(captions)) c.slides = c.slides.map((s, i) => ({ ...s, caption: captions[i] }));
    c.generated = { concept: c.concept, slides: structuredClone(c.slides), postCaption: c.postCaption };
  }

  const original = new Map(parts.map((p) => [p.id, p.text]));
  for (const id of accepted.keys()) {
    report.changed.push(id);
    report.before[id] = original.get(id) ?? "";
    const numbers = Array.isArray(appliedRaw[id]) ? (appliedRaw[id] as unknown[]) : [];
    report.applied[id] = numbers
      .map((n) => relevant[Number(n) - 1]?.id)
      .filter((pid): pid is string => typeof pid === "string");
  }
  return { project: next, report };
}
