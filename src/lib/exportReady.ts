import { draftsLeft } from "./stage";
import { findUnconfirmedInProject } from "./verify";
import { checkTextOf, isEdited } from "./drafts";
import type { LightroomSession, OutputKind, Photo, Project } from "./types";

/**
 * New exports, handled start to finish: the rules that the server
 * (lib/exportDrafts.ts) and Home share. When a Lightroom session or a
 * Resolve timeline ends, the companion picks the cover, writes the posts you
 * usually make and checks them, so Home can say "Smith wedding is ready: 2
 * posts. Approve all?". No server imports, so the browser can use it too.
 */

/** Where the companion is with an export, kept on the shoot as `autoDraft`. */
export interface AutoDraft {
  /** "writing" while he writes; "ready" once the posts are written; "failed" when he couldn't (the shoot page writes them instead). */
  state: "writing" | "ready" | "failed";
  /** The editing session that ended, so one export is handled once. */
  sessionId: string;
  startedAt: string;
  finishedAt?: string;
  /** The posts he wrote. */
  wrote?: OutputKind[];
  /** True when he moved your best-rated photo to the front as the cover. */
  coverPicked?: boolean;
  /** Why he couldn't, in plain words. */
  why?: string;
}

/** What Home shows for a shoot he finished: one card with Approve all, or Look first. */
export interface ReadyCard {
  /** Posts written and waiting for your yes. */
  posts: number;
  /** Names or numbers in them you never gave, to confirm before approving (lib/verify.ts). */
  toConfirm: number;
}

/**
 * A run that hasn't finished after this long has died with its server
 * (hosts stop background work after 5 minutes), so the shoot page may write
 * the posts itself.
 */
export const WRITING_GIVES_UP_MS = 6 * 60 * 1000;

/** True while he is writing this shoot's posts, so nobody else starts writing them too. */
export function writingNow(auto: AutoDraft | undefined, now = Date.now()): boolean {
  return auto?.state === "writing" && now - Date.parse(auto.startedAt) < WRITING_GIVES_UP_MS;
}

/**
 * The "ready for your yes" card for a shoot, or null. Only while every post
 * he wrote is still waiting, untouched: once you approve or edit one, the
 * shoot is yours and the usual Review row is enough.
 */
export function readyCard(project: Project): ReadyCard | null {
  const auto = project.autoDraft;
  if (auto?.state !== "ready" || !auto.wrote?.length) return null;
  const waiting = auto.wrote.filter((kind) => project[kind] && !project[kind]!.approved);
  if (waiting.length === 0 || waiting.length !== auto.wrote.length || draftsLeft(project) !== waiting.length) return null;
  if (waiting.some((kind) => isEdited(project, kind) || (project[kind]!.version ?? 1) > 1)) return null;
  const toConfirm = new Set(waiting.flatMap((kind) => findUnconfirmedInProject(project, checkTextOf(project, kind)).map((f) => f.phrase.toLowerCase()))).size;
  return { posts: waiting.length, toConfirm };
}

/**
 * The posts to write for an export: what you asked for most often on your
 * last shoots made with New shoot, else a social post with a blog post
 * (Lightroom) or with a TikTok script (a Resolve timeline is video). Only
 * kinds your plan makes.
 */
export function usualOutputs(
  recent: readonly (readonly OutputKind[] | undefined)[],
  source: LightroomSession["source"],
  planOutputs: readonly OutputKind[],
): OutputKind[] {
  const counts = new Map<string, { kinds: OutputKind[]; times: number }>();
  for (const make of recent.slice(0, 10)) {
    if (!make?.length) continue;
    const key = [...make].sort().join("+");
    const seen = counts.get(key);
    // The newest shoot's order is kept (the list is newest first).
    counts.set(key, { kinds: seen?.kinds ?? [...make], times: (seen?.times ?? 0) + 1 });
  }
  // Ties go to the most recent: Map keeps the order each was first seen, newest first.
  const favorite = [...counts.values()].sort((a, b) => b.times - a.times)[0]?.kinds;
  const wanted: OutputKind[] = favorite ?? (source === "resolve" ? ["carousel", "reel"] : ["carousel", "blog"]);
  return wanted.filter((kind) => planOutputs.includes(kind));
}

/** How much a photo's marks in Lightroom or Resolve say "this one": a pick, stars, a color label. */
function score(mark: { rating: number; pick: "pick" | "reject" | null; label: string } | undefined): number {
  if (!mark) return 0;
  return (mark.pick === "pick" ? 10 : mark.pick === "reject" ? -10 : 0) + mark.rating * 2 + (mark.label ? 1 : 0);
}

/**
 * The cover: the photo you marked best in Lightroom (a pick, then the most
 * stars), moved to the front. Returns the photos in their new order, or
 * null when the first one is already the best (or nothing was marked).
 */
export function bestFirst(photos: readonly Photo[], sessions: readonly LightroomSession[]): Photo[] | null {
  if (photos.length < 2) return null;
  const marks = new Map(sessions.flatMap((s) => s.photos.map((p) => [p.lrId, p] as const)));
  const scored = photos.map((photo, index) => ({ photo, index, score: photo.lrId ? score(marks.get(photo.lrId)) : 0 }));
  const best = scored.reduce((a, b) => (b.score > a.score ? b : a));
  if (best.index === 0 || best.score <= scored[0].score) return null;
  return [best.photo, ...photos.filter((_, i) => i !== best.index)];
}
