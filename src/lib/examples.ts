import { scrubSpecifics } from "./brandVoice";
import { creatorOf, DEFAULT_CREATOR_ID } from "./creators";
import { getPastWork, type PastPost, type PastSource } from "./pastWork";
import type { MeasuredPost } from "./social/results";
import { scores } from "./social/results";
import { getStorage } from "./storage";
import { isEdited } from "./drafts";
import type { DraftKind, Project, SampleKind } from "./types";

/**
 * Examples of the person's own writing, picked for each draft. A profile
 * describes a voice; a few real examples show it, which is the quickest way
 * for the writer to sound like someone. No extra work for the person: the
 * examples come from what they already did.
 *
 * Where they come from, best first:
 * 1. Drafts they approved after editing: their own words, on this app's
 *    kind of post. The strongest sign of how they want it.
 * 2. Drafts they approved as written.
 * 3. Their past posts and blog posts, read when they connected an account
 *    or their website (lib/pastWork.ts).
 * Posts that did well with their audience (lib/social/results.ts) and ones
 * about the same kind of shoot are preferred.
 *
 * Kept apart and safe:
 * - Only the same creator's work: a client's voice never sees the
 *   photographer's posts, and the other way round.
 * - Never a shoot marked not OK to post (isPrivateShoot), never the tour's
 *   sample shoot, never the shoot being written.
 * - Names, years, @handles and links are taken out (scrubSpecifics), and
 *   the writer is told the examples are about other shoots.
 */

/** How many examples go with each kind of draft. Blog posts are long, so fewer. */
export const EXAMPLES_FOR: Record<SampleKind, number> = { caption: 3, blog: 2 };
const MAX_EXAMPLE_CHARS: Record<SampleKind, number> = { caption: 900, blog: 1600 };

/** Which kind of writing a draft is, for matching examples. The story (narrative) is private notes, never a post. */
export function sampleKindOf(kind: DraftKind): SampleKind | null {
  return kind === "blog" ? "blog" : kind === "carousel" || kind === "reel" ? "caption" : null;
}

/**
 * True when the photographer said this shoot isn't OK to post. Its words
 * are never used as an example. The "OK to post?" question stores
 * Project.okToPost ("yes", "limits" or "no"); "limits" is still fine as a
 * style example, since only the words' rhythm is used.
 */
export function isPrivateShoot(project: Project): boolean {
  return (project as Project & { okToPost?: string }).okToPost === "no";
}

export interface Example {
  text: string;
  /** Where it came from, in a few words, for the writer and for Teach me. */
  from: string;
  /** Why it ranks where it does: higher is better. */
  score: number;
  /** The shoot it came from, or the past-work source. */
  origin: string;
}

const SOURCE_NAMES: Record<PastSource, string> = {
  instagram: "Instagram",
  facebook: "Facebook",
  threads: "Threads",
  x: "X",
  linkedin: "LinkedIn",
  bluesky: "Bluesky",
  pinterest: "Pinterest",
  google: "Google Business Profile",
  blog: "their blog",
};

/** The approved, public-facing words of one draft, or "" when it isn't approved. */
export function approvedWords(project: Project, kind: DraftKind): string {
  if (kind === "carousel" && project.carousel?.approved) return project.carousel.postCaption ?? "";
  if (kind === "reel" && project.reel?.approved) return project.reel.caption ?? "";
  if (kind === "blog" && project.blog?.approved) return [project.blog.title, project.blog.body].filter(Boolean).join("\n\n");
  return "";
}

const STOP = new Set(
  "the and for with that this from have has had was were are you your our their they them our just about into over what when where then than been being will would could there here very really so all its it's".split(" "),
);

/** The words a text is about (four letters or more), for matching shoots of the same kind. */
export function topicWords(text: string): Set<string> {
  return new Set((text.toLowerCase().match(/[a-z][a-z'-]{3,}/g) ?? []).filter((w) => !STOP.has(w)));
}

/** How much two sets of words overlap, 0 to 1. */
function overlap(a: Set<string>, b: Set<string>): number {
  if (!a.size || !b.size) return 0;
  let shared = 0;
  for (const w of a) if (b.has(w)) shared++;
  return shared / Math.min(a.size, b.size);
}

/** What this shoot is about, from its name, confirmed details and notes. */
function aboutShoot(project: Project): Set<string> {
  return topicWords([project.name, ...project.details.map((d) => `${d.label} ${d.value}`), ...project.notes.map((n) => n.text)].join(" "));
}

export interface ExampleSources {
  /** Every shoot the person has (any creator: they are filtered here). */
  projects: Project[];
  /** Past work saved for this creator (lib/pastWork.ts saves it only for the photographer's own voice). */
  past: PastPost[];
  /** Published posts with results (the photographer's own accounts only). */
  measured: MeasuredPost[];
}

/**
 * Picks the examples for one draft from everything available. Pure, so the
 * choice can be tested and measured (experiments/personalization).
 */
export function pickExamples(project: Project, kind: DraftKind, sources: ExampleSources, now = Date.now()): Example[] {
  const want = sampleKindOf(kind);
  if (!want) return [];
  const creator = creatorOf(project);
  const about = aboutShoot(project);
  const results = scores(sources.measured);
  // A shoot's best result across the posts that went out from it.
  const resultOf = new Map<string, number>();
  for (const post of sources.measured) resultOf.set(post.projectId, Math.max(resultOf.get(post.projectId) ?? 0, results.get(post.id) ?? 0));
  const fresh = (at: string) => {
    const days = (now - Date.parse(at)) / 86_400_000;
    return Number.isFinite(days) ? Math.max(0, 1 - days / 365) * 0.5 : 0;
  };
  const liked = (lift: number | undefined) => (lift === undefined ? 0 : Math.min(1.5, Math.max(-0.5, (lift - 1) * 0.75)));

  const found: Example[] = [];
  for (const other of sources.projects) {
    if (other.id === project.id || other.sample || isPrivateShoot(other) || creatorOf(other) !== creator) continue;
    for (const k of ["carousel", "reel", "blog"] as const) {
      if (sampleKindOf(k) !== want) continue;
      const words = approvedWords(other, k).trim();
      if (words.length < 40) continue;
      const edited = isEdited(other, k);
      found.push({
        text: words,
        from: `${edited ? "a post they approved after editing it" : "a post they approved as written"}`,
        score: (edited ? 3 : 2) + 1.5 * overlap(about, aboutShoot(other)) + fresh(other.updatedAt) + liked(resultOf.get(other.id)),
        origin: other.id,
      });
    }
  }
  // Past work is read per creator (sources.past is this creator's own), and only ever saved for the photographer's own voice.
  {
    const kindPosts = sources.past.filter((p) => p.kind === want);
    const reactions = kindPosts.map((p) => p.reactions).filter((n): n is number => n !== undefined).sort((a, b) => a - b);
    const usual = reactions.length ? Math.max(1, reactions[Math.floor(reactions.length / 2)]) : 0;
    for (const post of kindPosts) {
      found.push({
        text: post.text,
        from: `their own ${post.kind === "blog" ? "blog post" : "post"} on ${SOURCE_NAMES[post.source]}`,
        score: 1.5 + 1.5 * overlap(about, topicWords(post.text)) + fresh(post.at) + (usual && post.reactions !== undefined ? liked(post.reactions / usual) : 0),
        origin: `past:${post.id}`,
      });
    }
  }
  found.sort((a, b) => b.score - a.score);
  // One per shoot, so a single long shoot doesn't fill every slot.
  const picked: Example[] = [];
  const used = new Set<string>();
  for (const example of found) {
    if (picked.length >= EXAMPLES_FOR[want]) break;
    if (used.has(example.origin)) continue;
    used.add(example.origin);
    picked.push({ ...example, text: trimTo(scrubSpecifics(example.text), MAX_EXAMPLE_CHARS[want]) });
  }
  return picked;
}

/** Cuts long text at a paragraph or sentence end near the limit. */
function trimTo(text: string, max: number): string {
  if (text.length <= max) return text;
  const cut = text.slice(0, max);
  const end = Math.max(cut.lastIndexOf("\n\n"), cut.lastIndexOf(". "));
  return `${end > max * 0.5 ? cut.slice(0, end + 1) : cut}…`;
}

/** The part of a draft request that carries the examples. Empty when there are none, so the request is unchanged. */
export function buildExamplesSection(examples: Example[]): string {
  if (!examples.length) return "";
  const blocks = examples.map((e, i) => `EXAMPLE ${i + 1} (${e.from})\n<<<\n${e.text}\n>>>`);
  return `HOW THEY HAVE WRITTEN BEFORE (their own words, about other shoots; names were replaced with [name])
${blocks.join("\n\n")}

How to use these examples:
- Match their length, rhythm, how they open and close, punctuation, emoji and hashtag habits, and how they talk to the reader.
- They are about other shoots. Never take a fact, name, place, event, detail or whole phrase from them, and never write a [placeholder].
- The creator's preferences and instructions win where they differ.`;
}

/**
 * Examples for one draft, read from storage. Never throws: without
 * examples the draft is written as it was before.
 */
export async function examplesFor(project: Project, kind: DraftKind): Promise<Example[]> {
  if (!sampleKindOf(kind) || project.sample) return [];
  try {
    const creator = creatorOf(project);
    const [projects, past, measured] = await Promise.all([
      getStorage().listJson<Project>("projects"),
      getPastWork(creator).then((w) => w.posts),
      creator === DEFAULT_CREATOR_ID ? import("./social/publishServer").then((m) => m.measuredPosts()) : Promise.resolve([]),
    ]);
    return pickExamples(project, kind, { projects, past, measured });
  } catch (error) {
    console.warn(`[examples] ${(error as Error).message}`);
    return [];
  }
}
