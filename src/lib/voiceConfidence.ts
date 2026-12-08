import { activeProfile } from "./brandVoice";
import { getLearning } from "./learning";
import { getPastWork, type PastSource } from "./pastWork";
import { DEFAULT_CREATOR_ID } from "./creators";
import type { CreatorLearning, FeedbackEvent } from "./types";

/**
 * How well the companion knows someone's voice, worked out from what they
 * already do: drafts approved as written, edits, posts read from their
 * accounts and site. The point is to ask less as it learns: once it knows
 * them, Teach me becomes something to look at rather than something to do,
 * the Home card stops inviting them to teach, and tone suggestions (which
 * each need an answer) stop being offered on new shoots.
 *
 * It is never shown as a score, only as a plain sentence.
 */

export type VoiceLevel = "new" | "learning" | "knows";

export interface VoiceConfidence {
  level: VoiceLevel;
  /** The sentence shown on Home and Teach me. */
  line: string;
  /** Of the most recent approvals (at most RECENT), how many were taken as first written. */
  recent: { approved: number; asWritten: number };
  /** Posts read from each connected account or site. */
  pastPosts: Partial<Record<PastSource, number>>;
  /** Habits in use (told, or settled from edits). */
  habits: number;
  /** True while it still asks things (tone suggestions); false once it knows them. */
  asks: boolean;
}

/** Approvals looked at for "approved as written". */
export const RECENT = 6;
/** At least this many recent approvals, and this share of them as written, to "know" someone. */
const KNOWS_AFTER = 4;
const KNOWS_RATE = 0.6;
/** With this many of their own posts read and a profile in use, fewer approvals are enough. */
const MANY_POSTS = 10;

const SOURCE_WORDS: Record<PastSource, string> = {
  instagram: "Instagram",
  facebook: "Facebook",
  threads: "Threads",
  x: "X",
  linkedin: "LinkedIn",
  bluesky: "Bluesky",
  pinterest: "Pinterest",
  google: "Google Business Profile",
  blog: "blog",
};

/** Whole-draft approvals of posts (not the private story), oldest first. */
function approvals(events: FeedbackEvent[]): FeedbackEvent[] {
  return events.filter((e) => e.verdict === "approve" && e.component === "whole" && e.kind !== "narrative" && e.kind !== "question");
}

/** "3 drafts" / "1 draft". */
const count = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/** Pure: the confidence from what's known. Tested and used by the eval. */
export function confidenceFrom(input: {
  learning: CreatorLearning;
  pastPosts: Partial<Record<PastSource, number>>;
  hasProfile: boolean;
}): VoiceConfidence {
  const approved = approvals(input.learning.events);
  const recentList = approved.slice(-RECENT);
  const asWritten = recentList.filter((e) => e.version === 1 && e.edited !== true).length;
  const habits = input.learning.preferences.filter(
    (p) => p.status === "active" && (p.origin === "explicit" || p.strength === "established"),
  ).length;
  const posts = Object.values(input.pastPosts).reduce((n, v) => n + (v ?? 0), 0);
  const edits = approved.filter((e) => e.edited === true).length;
  const rate = recentList.length ? asWritten / recentList.length : 0;

  const knows =
    (recentList.length >= KNOWS_AFTER && rate >= KNOWS_RATE) ||
    (posts >= MANY_POSTS && input.hasProfile && recentList.length >= 2 && rate >= 0.5);
  const anything = approved.length > 0 || posts > 0 || input.hasProfile || habits > 0 || (input.learning.said?.length ?? 0) > 0 || !!input.learning.talk;
  const level: VoiceLevel = knows ? "knows" : anything ? "learning" : "new";

  const from: string[] = [];
  const sources = Object.entries(input.pastPosts).filter(([, n]) => (n ?? 0) > 0) as [PastSource, number][];
  for (const [source, n] of sources) from.push(`${count(n, `${source === "blog" ? "blog post" : "post"}`)} on your ${SOURCE_WORDS[source]}`);
  if (approved.length) from.push(count(approved.length, "draft") + " you approved");
  if (edits) from.push(`your changes to ${count(edits, "draft")}`);

  const line =
    level === "knows"
      ? `I know your voice well: ${asWritten} of your last ${recentList.length} drafts went out as I wrote them. Nothing to teach here. I keep learning from your edits.`
      : level === "learning"
        ? `Learning from what you already do${from.length ? `: ${joinWords(from)}` : ""}. Nothing you need to do here.`
        : "I learn from the drafts you approve and change. Connect your website or Instagram in Settings and I'll read your past posts too.";
  return { level, line, recent: { approved: recentList.length, asWritten }, pastPosts: input.pastPosts, habits, asks: level !== "knows" };
}

/** "a, b and c". */
function joinWords(parts: string[]): string {
  return parts.length <= 1 ? (parts[0] ?? "") : `${parts.slice(0, -1).join(", ")} and ${parts.at(-1)}`;
}

/** How well the companion knows this creator's voice now. */
export async function voiceConfidence(creatorId: string = DEFAULT_CREATOR_ID): Promise<VoiceConfidence> {
  const [learning, past, profile] = await Promise.all([
    getLearning(creatorId),
    creatorId === DEFAULT_CREATOR_ID ? getPastWork(creatorId) : Promise.resolve({ posts: [] as { source: PastSource }[] }),
    activeProfile(creatorId),
  ]);
  const pastPosts: Partial<Record<PastSource, number>> = {};
  for (const post of past.posts) pastPosts[post.source] = (pastPosts[post.source] ?? 0) + 1;
  return confidenceFrom({ learning, pastPosts, hasProfile: profile !== null });
}
