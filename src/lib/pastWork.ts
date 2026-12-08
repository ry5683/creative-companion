import { randomUUID } from "node:crypto";
import { activeProfile, extractProfile, getBrandVoice, MAX_SAMPLES, MIN_SAMPLES, setVoiceFromPosts } from "./brandVoice";
import type { AIProvider } from "./ai/provider";
import { creatorKey, DEFAULT_CREATOR_ID } from "./creators";
import { fetchBlogPosts } from "./site/fetchSite";
import type { FeedPost } from "./site/feed";
import type { EarlierPost } from "./social/providers/types";
import { isPlatform, type Platform } from "./social/accounts";
import { getStorage } from "./storage";
import type { SampleKind } from "./types";

/**
 * Your past work: posts and blog posts you already published, read once
 * when you connect an account or your website. Nothing to type or paste:
 * the companion learns how you write from what you've already written.
 *
 * What's read is kept per creator, only for the photographer's own voice
 * (connected accounts and their website are theirs, never a client's). It
 * is used two ways:
 * - right away, to write a "How you sound" profile if there is none yet
 *   (learnVoiceFromPastWork), so the very first draft sounds like them;
 * - on every draft, the most fitting few are shown to the writer as
 *   examples of their own words (lib/examples.ts).
 *
 * Disconnecting an account forgets the posts read from it.
 */

export type PastSource = Platform | "blog";

export interface PastPost {
  id: string;
  source: PastSource;
  /** Captions (social posts) or blog posts. */
  kind: SampleKind;
  /** The words, as plain text. A blog post starts with its title on its own line. */
  text: string;
  url: string | null;
  /** When it was published (ISO), or when it was read if the source didn't say. */
  at: string;
  /** Likes plus comments, where the platform says. */
  reactions?: number;
}

export interface PastWork {
  posts: PastPost[];
  /** When each source was last read. */
  readAt: Partial<Record<PastSource, string>>;
}

/** How many posts are read from each account, and kept from each source. */
export const READ_PER_SOURCE = 50;
const MAX_CAPTION_CHARS = 3000;
const MAX_BLOG_CHARS = 6000;
/** Shorter than this teaches nothing about how someone writes ("📸", "Link in bio"). */
export const MIN_WORDS_CHARS = 40;

const pastKey = (creatorId: string) => `${creatorKey(creatorId)}/past-work.json`;

/** A creator's past work, or nothing read yet. */
export async function getPastWork(creatorId: string = DEFAULT_CREATOR_ID): Promise<PastWork> {
  const saved = await getStorage().readJson<Partial<PastWork>>(pastKey(creatorId));
  return { posts: saved?.posts ?? [], readAt: saved?.readAt ?? {} };
}

const queues = new Map<string, Promise<unknown>>();

/** Changes past work and saves it, one change at a time per creator. */
function updatePastWork<T>(creatorId: string, change: (work: PastWork) => T): Promise<T> {
  const key = pastKey(creatorId);
  const next = (queues.get(key) ?? Promise.resolve()).then(async () => {
    const work = await getPastWork(creatorId);
    const result = change(work);
    await getStorage().writeJson(key, work);
    return result;
  });
  queues.set(key, next.catch(() => undefined));
  return next;
}

/** Social posts as past work: only ones with enough words, trimmed to a sensible length. */
export function fromSocial(source: Platform, posts: EarlierPost[], now = new Date().toISOString()): PastPost[] {
  return posts
    .filter((p) => p.text.trim().length >= MIN_WORDS_CHARS)
    .slice(0, READ_PER_SOURCE)
    .map((p) => ({
      id: randomUUID(),
      source,
      kind: "caption" as const,
      text: p.text.trim().slice(0, MAX_CAPTION_CHARS),
      url: p.url,
      at: p.at || now,
      ...(p.reactions !== undefined ? { reactions: p.reactions } : {}),
    }));
}

/** Blog posts from the site's feed as past work. Feeds that carry only a line or two per post still count when it's enough. */
export function fromBlog(posts: FeedPost[], now = new Date().toISOString()): PastPost[] {
  return posts
    .map((p) => ({ ...p, words: [p.title, p.text].filter(Boolean).join("\n\n").trim() }))
    .filter((p) => p.text.trim().length >= MIN_WORDS_CHARS * 2)
    .slice(0, READ_PER_SOURCE)
    .map((p) => ({ id: randomUUID(), source: "blog" as const, kind: "blog" as const, text: p.words.slice(0, MAX_BLOG_CHARS), url: p.url, at: p.at ?? now }));
}

/** Replaces what was read from one source with a fresh read. Returns how many posts were kept. */
export async function savePastPosts(creatorId: string, source: PastSource, posts: PastPost[]): Promise<number> {
  return updatePastWork(creatorId, (work) => {
    work.posts = [...work.posts.filter((p) => p.source !== source), ...posts.filter((p) => p.source === source)];
    work.readAt[source] = new Date().toISOString();
    return posts.length;
  });
}

/** Forgets everything read from one source (an account was disconnected), or from all of them. */
export async function forgetPastWork(creatorId: string, source?: PastSource): Promise<void> {
  await updatePastWork(creatorId, (work) => {
    work.posts = source ? work.posts.filter((p) => p.source !== source) : [];
    if (source) delete work.readAt[source];
    else work.readAt = {};
  });
}

/**
 * The posts that show someone's voice best, for a profile: the ones people
 * responded to most, then the newest, mixing captions and blog posts so
 * both get described.
 */
export function bestForProfile(posts: PastPost[], max = MAX_SAMPLES): PastPost[] {
  const rank = (a: PastPost, b: PastPost) => (b.reactions ?? -1) - (a.reactions ?? -1) || b.at.localeCompare(a.at);
  const captions = posts.filter((p) => p.kind === "caption").sort(rank);
  const blogs = posts.filter((p) => p.kind === "blog").sort(rank);
  const out: PastPost[] = [];
  // Alternate while both last, so neither kind crowds the other out.
  while (out.length < max && (captions.length || blogs.length)) {
    const next = (out.length % 2 === 0 ? captions.shift() ?? blogs.shift() : blogs.shift() ?? captions.shift())!;
    out.push(next);
  }
  return out;
}

/**
 * Writes the "How you sound" profile from past work when there isn't one
 * yet, and uses it at once. Never touches a profile the person already
 * has (approved, edited, or waiting for them). Returns true when it made one.
 */
export async function learnVoiceFromPastWork(creatorId: string = DEFAULT_CREATOR_ID, options: { provider?: AIProvider } = {}): Promise<boolean> {
  const voice = await getBrandVoice(creatorId);
  if (voice.profile || (await activeProfile(creatorId))) return false;
  const best = bestForProfile((await getPastWork(creatorId)).posts);
  // Samples the person pasted themselves come first; past posts fill the rest.
  const own = voice.samples.filter((s) => s.text.trim().length >= 80);
  const fill = best.slice(0, Math.max(0, MAX_SAMPLES - own.length)).map((p) => ({ id: p.id, kind: p.kind, text: p.text }));
  if (own.length + fill.length < MIN_SAMPLES) return false;
  await setVoiceFromPosts(creatorId, [...own, ...fill]);
  await extractProfile({ creatorId, provider: options.provider });
  await setVoiceFromPosts(creatorId, null, { approve: true });
  return true;
}

/** Reads the person's blog from their website's feed and learns from it. Returns how many posts were read. */
export async function readBlogFromSite(address: string, options: { provider?: AIProvider; fetch?: typeof fetchBlogPosts } = {}): Promise<number> {
  const posts = fromBlog(await (options.fetch ?? fetchBlogPosts)(address));
  if (!posts.length) return 0;
  await savePastPosts(DEFAULT_CREATOR_ID, "blog", posts);
  await learnVoiceFromPastWork(DEFAULT_CREATOR_ID, options).catch((error) => console.warn(`[past work] profile: ${(error as Error).message}`));
  return posts.length;
}

/** Reads the newest posts on a connected account and learns from them. Returns how many posts were read. */
export async function readPostsFromAccount(platform: Platform, options: { provider?: AIProvider } = {}): Promise<number> {
  const { connectionFor } = await import("./social/publishServer");
  const { providerFor } = await import("./social/providers");
  const provider = providerFor(platform);
  const connection = await connectionFor(platform);
  if (!connection || !provider.fetchEarlierPosts) return 0;
  const posts = fromSocial(platform, await provider.fetchEarlierPosts(connection, READ_PER_SOURCE));
  if (!posts.length) return 0;
  await savePastPosts(DEFAULT_CREATOR_ID, platform, posts);
  await learnVoiceFromPastWork(DEFAULT_CREATOR_ID, options).catch((error) => console.warn(`[past work] profile: ${(error as Error).message}`));
  return posts.length;
}

/** For the connect routes: reads a newly connected account's posts, logging (never throwing) a failure. */
export async function readPostsInBackground(platform: unknown): Promise<void> {
  if (!isPlatform(platform)) return;
  await readPostsFromAccount(platform).catch((error) =>
    console.warn(`[past work] ${platform}: ${(error as Error).message?.slice(0, 200)}`),
  );
}
