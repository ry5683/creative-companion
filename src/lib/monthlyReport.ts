/**
 * The monthly report (Studio): what a month of shoots showed about the
 * photographer's writing, built from what they already did in the app:
 * approvals, edits, the changes they asked for, the tones they said yes or
 * no to, and what the companion learned. Nothing is asked of an AI.
 *
 * Pure, and safe in the browser: the server gathers the data
 * (lib/monthlyReportServer.ts) and this turns it into the report, so it can
 * be tested on its own; the page uses its names and month helpers.
 */
import { SIMILAR, similarity } from "./scope";
import type { CreatorLearning, DraftKind, OutputKind, Project, ToneId } from "./types";

/** The kinds of post, as people name them. */
export type ReportKind = "social" | "blog" | "tiktok";

const KIND_OF: Record<OutputKind, ReportKind> = { carousel: "social", blog: "blog", reel: "tiktok" };
export const REPORT_KIND_NAMES: Record<ReportKind, [one: string, many: string]> = {
  social: ["social post", "social posts"],
  blog: ["blog post", "blog posts"],
  tiktok: ["TikTok", "TikToks"],
};

/**
 * About how long each kind of post takes to write by hand, in minutes, for
 * "time saved". Deliberately modest: a caption 20 minutes, a TikTok script
 * 30, a blog post an hour.
 */
export const MINUTES_BY_HAND: Record<ReportKind, number> = { social: 20, tiktok: 30, blog: 60 };

export interface ReportPost {
  projectId: string;
  projectName: string;
  kind: ReportKind;
  /** Its opening line or title. */
  title: string;
  /** Approved as first written: version 1, no edits, nothing asked to change. */
  firstTry: boolean;
  at: string;
}

export interface MonthlyReport {
  /** "2026-12". */
  month: string;
  creatorId: string;
  creatorName: string;
  /** Shoots started this month. */
  shoots: number;
  approved: Record<ReportKind, number> & { total: number };
  /** Approved as first written. */
  firstTry: number;
  /** Approved after the photographer edited the words. */
  edited: number;
  /** Rewrites asked for. */
  rewrites: number;
  /** The month before, to compare. */
  before: { approved: number; firstTry: number };
  /** An estimate: what the approved posts would have taken to write by hand. */
  minutesSaved: number;
  /** What was asked to change most, grouped when it was said more than once in other words. */
  changedMost: { text: string; times: number }[];
  /** Which parts of the drafts were changed. */
  partsChanged: { part: string; times: number }[];
  /** Words that kept coming back in approved posts. */
  wordsLanded: { word: string; posts: number }[];
  /** Words the photographer brought in when editing, and words they took out. */
  wordsAdded: { word: string; posts: number }[];
  wordsCut: { word: string; posts: number }[];
  /** Tones offered this month, with the yes and no answers. */
  tones: { id: ToneId; name: string; yes: number; no: number }[];
  /** What the companion learned this month. */
  learned: { text: string; established: boolean }[];
  /** The month's approved posts, first tries first. */
  posts: ReportPost[];
}

/** A month as "YYYY-MM", or null. */
export function readMonth(value: unknown): string | null {
  if (typeof value !== "string" || !/^\d{4}-(0[1-9]|1[0-2])$/.test(value)) return null;
  return value;
}

export function shiftMonth(month: string, by: number): string {
  const [y, m] = month.split("-").map(Number);
  const d = new Date(Date.UTC(y, m - 1 + by, 1));
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}`;
}

/** "December 2026". */
export function monthName(month: string): string {
  const [y, m] = month.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, 1)).toLocaleDateString("en-US", { month: "long", year: "numeric", timeZone: "UTC" });
}

/**
 * When a month starts and ends, as instants, for someone whose clock is
 * `offsetMinutes` behind UTC (as the browser's getTimezoneOffset() says).
 */
export function monthBounds(month: string, offsetMinutes = 0): { from: number; to: number } {
  const [y, m] = month.split("-").map(Number);
  const shift = offsetMinutes * 60_000;
  return { from: Date.UTC(y, m - 1, 1) + shift, to: Date.UTC(y, m, 1) + shift };
}

/** Common words that say nothing about a voice. */
const STOP = new Set(
  `about above after again against also always among another around because been before being below between both bring brought
  came cannot come could didn does doing done down during each even ever every first from further getting give given going gone
  good great have having here hers herself himself into it's its itself just keep know last later least less like little made
  make many maybe might more most much must myself never next nothing once only other ours ourselves over own really right same
  say said see seen should since some something still such sure take than that that's their theirs them themselves then there
  these they they're thing things this those though through today together told took toward under until upon very want wanted
  well went were what when where which while whole whom whose will with within without would year years yet your yours yourself
  yourselves i'm i've we're we've you're you've let's there's here's what's dont didn't doesn't isn't wasn't weren't won't
  wouldn't couldn't shouldn't can't`.split(/\s+/),
);

/** The distinct words of a text worth counting: four letters or more, not common, not from the shoot's own names. */
export function voiceWords(text: string, skip: Set<string> = new Set()): Set<string> {
  const out = new Set<string>();
  for (const raw of text.toLowerCase().match(/[a-z][a-z'’-]*[a-z]/g) ?? []) {
    const word = raw.replace(/’/g, "'").replace(/'s$/, "");
    if (word.length >= 4 && !STOP.has(word) && !skip.has(word)) out.add(word);
  }
  return out;
}

/**
 * The words of a shoot that are names and facts, so they don't crowd out the
 * voice: its name, its details, and the names in its notes (words written
 * with a capital letter mid-sentence, such as a venue or a bakery).
 */
export function factWords(project: Pick<Project, "name" | "details" | "notes">): Set<string> {
  const names = project.notes.flatMap((n) => [...n.text.matchAll(/(?<=[a-z0-9,;:]\s+)[A-Z][a-zA-Z'’-]+/g)].map((m) => m[0]));
  return voiceWords([project.name, ...project.details.map((d) => d.value), ...names].join(" "));
}

/** Counts in how many texts each word appears, most first; at least `min` texts. */
function rank(sets: Set<string>[], min: number, top: number): { word: string; posts: number }[] {
  const counts = new Map<string, number>();
  for (const set of sets) for (const word of set) counts.set(word, (counts.get(word) ?? 0) + 1);
  return [...counts]
    .filter(([, n]) => n >= min)
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .slice(0, top)
    .map(([word, posts]) => ({ word, posts }));
}

/** What a draft's text was when written, and what it is now. */
function draftTexts(project: Project, kind: OutputKind): { written: string; now: string; title: string } | null {
  if (kind === "carousel" && project.carousel) {
    const c = project.carousel;
    return { written: c.generated.postCaption, now: c.postCaption, title: c.postCaption };
  }
  if (kind === "blog" && project.blog) {
    const b = project.blog;
    return { written: `${b.generated.title}\n${b.generated.body}`, now: `${b.title}\n${b.body}`, title: b.title };
  }
  if (kind === "reel" && project.reel) {
    const r = project.reel;
    const words = (c: { hook: string; caption: string; shots: { text: string; voiceover: string }[] }) =>
      [c.hook, c.caption, ...c.shots.flatMap((s) => [s.text, s.voiceover])].join("\n");
    return { written: words(r.generated), now: words(r), title: r.hook || r.caption };
  }
  return null;
}

const firstLine = (text: string) => text.split(/\n+/).find((l) => l.trim())?.trim().slice(0, 120) ?? "";

/** Which part of a draft a piece of feedback was about, as people name it. */
export function partName(component: string): string {
  if (component === "title" || component === "hook") return "Openings and titles";
  if (["slides", "shots", "photos", "cover"].includes(component)) return "Photo picks";
  if (component === "music") return "Music";
  if (component === "concept") return "The idea";
  return "The words";
}

const isOutput = (kind: DraftKind | "question"): kind is OutputKind => kind === "carousel" || kind === "blog" || kind === "reel";

/**
 * Builds the report for one creator and month from their learning and
 * shoots. `bounds` is the month (monthBounds), `before` the month before.
 */
export function buildReport(input: {
  month: string;
  creatorId: string;
  creatorName: string;
  learning: CreatorLearning;
  projects: Project[];
  bounds: { from: number; to: number };
  before: { from: number; to: number };
  /** The tones' names, in the order they are offered (lib/tones.ts). */
  toneNames: { id: ToneId; name: string }[];
}): MonthlyReport {
  const { learning, projects, bounds } = input;
  const inside = (at: string, b = bounds) => {
    const t = Date.parse(at);
    return t >= b.from && t < b.to;
  };
  const byId = new Map(projects.map((p) => [p.id, p]));
  const events = [...learning.events].sort((a, b) => a.at.localeCompare(b.at));

  /** Asked to change something on this draft since its last approval. */
  const asked = new Map<string, number>();
  const approvals: { event: (typeof events)[number]; firstTry: boolean }[] = [];
  const beforeApprovals: boolean[] = [];
  for (const event of events) {
    if (!isOutput(event.kind)) continue;
    const key = `${event.projectId}:${event.kind}`;
    if (event.verdict === "reject" || event.verdict === "comment" || event.verdict === "revise") asked.set(key, (asked.get(key) ?? 0) + 1);
    if (event.verdict !== "approve" || event.component !== "whole") continue;
    const firstTry = event.version === 1 && event.edited !== true && (asked.get(key) ?? 0) === 0;
    asked.set(key, 0);
    if (inside(event.at)) approvals.push({ event, firstTry });
    else if (inside(event.at, input.before)) beforeApprovals.push(firstTry);
  }

  // A draft approved twice in a month (approved, opened again, approved) counts once: the last time.
  const latest = new Map<string, (typeof approvals)[number]>();
  for (const a of approvals) latest.set(`${a.event.projectId}:${a.event.kind}`, a);
  // One taken back later in the month (and not approved again) didn't go out.
  const takenBack = (a: (typeof approvals)[number]) =>
    events.some((e) => e.verdict === "unapprove" && e.projectId === a.event.projectId && e.kind === a.event.kind && e.at > a.event.at && inside(e.at));
  const counted = [...latest.values()].filter((a) => !takenBack(a));

  const approved = { social: 0, blog: 0, tiktok: 0, total: 0 };
  const posts: ReportPost[] = [];
  const landed: Set<string>[] = [];
  const added: Set<string>[] = [];
  const cut: Set<string>[] = [];
  for (const { event, firstTry } of counted) {
    const kind = KIND_OF[event.kind as OutputKind];
    approved[kind] += 1;
    approved.total += 1;
    const project = byId.get(event.projectId);
    const texts = project ? draftTexts(project, event.kind as OutputKind) : null;
    if (!project || !texts) continue;
    posts.push({ projectId: project.id, projectName: project.name, kind, title: firstLine(texts.title), firstTry, at: event.at });
    const skip = factWords(project);
    const now = voiceWords(texts.now, skip);
    landed.push(now);
    if (event.edited) {
      const written = voiceWords(texts.written, skip);
      added.push(new Set([...now].filter((w) => !written.has(w))));
      cut.push(new Set([...written].filter((w) => !now.has(w))));
    }
  }
  posts.sort((a, b) => Number(b.firstTry) - Number(a.firstTry) || b.at.localeCompare(a.at));

  // What was asked to change: the photographer's own words, grouped when they said the same thing again.
  const changes = events.filter((e) => inside(e.at) && isOutput(e.kind) && (e.verdict === "reject" || e.verdict === "comment"));
  const groups: { text: string; times: number }[] = [];
  for (const e of changes) {
    const text = e.forgotten ? "" : e.text.trim();
    if (!text || e.scope === "fact") continue;
    const same = groups.find((g) => similarity(g.text, text) >= SIMILAR);
    if (same) same.times += 1;
    else groups.push({ text: text.slice(0, 200), times: 1 });
  }
  const parts = new Map<string, number>();
  for (const e of changes) parts.set(partName(e.component), (parts.get(partName(e.component)) ?? 0) + 1);

  const tones = input.toneNames.map((tone) => {
    const offered = learning.tones?.[tone.id]?.offered ?? [];
    const answered = offered.filter((o) => o.answeredAt && inside(o.answeredAt));
    return { id: tone.id, name: tone.name, yes: answered.filter((o) => o.answer === "yes").length, no: answered.filter((o) => o.answer === "no").length };
  }).filter((t) => t.yes + t.no > 0);

  const few = counted.length < 4;
  return {
    month: input.month,
    creatorId: input.creatorId,
    creatorName: input.creatorName,
    shoots: projects.filter((p) => inside(p.createdAt)).length,
    approved,
    firstTry: counted.filter((a) => a.firstTry).length,
    edited: counted.filter((a) => a.event.edited).length,
    rewrites: events.filter((e) => inside(e.at) && isOutput(e.kind) && e.verdict === "revise").length,
    before: { approved: beforeApprovals.length, firstTry: beforeApprovals.filter(Boolean).length },
    minutesSaved: (["social", "blog", "tiktok"] as const).reduce((sum, k) => sum + approved[k] * MINUTES_BY_HAND[k], 0),
    changedMost: groups.sort((a, b) => b.times - a.times).slice(0, 5),
    partsChanged: [...parts].map(([part, times]) => ({ part, times })).sort((a, b) => b.times - a.times),
    wordsLanded: rank(landed, few ? 1 : 2, 10),
    wordsAdded: rank(added, 1, 8),
    wordsCut: rank(cut, 1, 8),
    tones,
    learned: learning.preferences
      .filter((p) => p.status !== "retired" && inside(p.createdAt))
      .map((p) => ({ text: p.text, established: p.strength === "established" })),
    posts,
  };
}
