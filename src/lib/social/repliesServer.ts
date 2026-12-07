import { getProvider, type AIProvider } from "../ai/provider";
import { requireFeature } from "../billing/plan";
import { DEFAULT_CREATOR_ID, getCreator } from "../creators";
import { AppError, badRequest } from "../errors";
import { parseJson, writingStyle } from "../service";
import { getStorage } from "../storage";
import type { Project } from "../types";
import { CAN, PLATFORM_NAMES, PLATFORMS, type Platform } from "./accounts";
import {
  CHECK_EVERY_MS,
  LOOK_BACK_DAYS,
  MAX_REPLY_CHARS,
  emptyInbox,
  headline,
  isCategory,
  learnFromSent,
  mergeItems,
  sortItems,
  type Inbox,
  type InboxItem,
  type Incoming,
} from "./inbox";
import { providerFor } from "./providers";
import { PlatformError } from "./providers/types";
import { connectionFor } from "./publishServer";
import { publishStore } from "./store";

/**
 * Replies in your voice, on the server: reads new comments and messages
 * from each connected account, sorts them and drafts a reply to each in the
 * person's voice (one AI call per batch), and sends the reply they approve.
 *
 * The inbox is one document in the person's own storage
 * (social/inbox.json), so it's private to them like their shoots.
 */

const KEY = "social/inbox.json";
/** Comments and messages drafted per AI call. */
const BATCH = 12;

async function load(): Promise<Inbox> {
  const saved = await getStorage().readJson<Inbox>(KEY);
  return { ...emptyInbox(), ...(saved ?? {}) };
}

const save = (inbox: Inbox) => getStorage().writeJson(KEY, inbox);

/** What the page shows. */
export interface RepliesView {
  items: InboxItem[];
  headline: string;
  /** Connected platforms that can bring replies, and any that couldn't be read. */
  platforms: { platform: Platform; problem: string | null }[];
  /** Connected platforms that don't let apps read replies (LinkedIn). */
  unsupported: Platform[];
}

async function view(inbox: Inbox): Promise<RepliesView> {
  const accounts = await publishStore()
    .accounts()
    .catch(() => []);
  const connected = accounts.filter((a) => a.status === "ok").map((a) => a.platform);
  const readable = connected.filter((p) => CAN[p].comments || CAN[p].messages);
  return {
    items: sortItems(inbox.items),
    headline: headline(inbox.items),
    platforms: readable.map((platform) => ({ platform, problem: inbox.problems[platform] ?? null })),
    unsupported: connected.filter((p) => !readable.includes(p)),
  };
}

/** The inbox, read again from each platform when it's been a couple of minutes (or `force`). */
export async function replies(options: { refresh?: boolean; force?: boolean; provider?: AIProvider } = {}): Promise<RepliesView> {
  await requireFeature("replies");
  const inbox = await load();
  if (options.refresh) await refresh(inbox, options);
  return view(inbox);
}

async function refresh(inbox: Inbox, options: { force?: boolean; provider?: AIProvider }): Promise<void> {
  const store = publishStore();
  const accounts = (await store.accounts()).filter((a) => a.status === "ok");
  const now = Date.now();
  const fresh: InboxItem[] = [];
  let changed = false;
  for (const { platform } of accounts) {
    const provider = providerFor(platform);
    if (!provider.fetchIncoming || !(CAN[platform].comments || CAN[platform].messages)) continue;
    const last = inbox.checkedAt[platform];
    if (!options.force && last && now - Date.parse(last) < CHECK_EVERY_MS) continue;
    // A minute of overlap, so nothing written during the last read is missed. Repeats are dropped by id.
    const since = new Date(last ? Date.parse(last) - 60_000 : now - LOOK_BACK_DAYS * 86_400_000).toISOString();
    changed = true;
    try {
      const connection = await connectionFor(platform, store);
      if (!connection) continue;
      const items = await provider.fetchIncoming(connection, since);
      for (const item of items) fresh.push(newItem(platform, item));
      inbox.checkedAt[platform] = new Date(now).toISOString();
      delete inbox.problems[platform];
    } catch (error) {
      if (!(error instanceof PlatformError)) throw error;
      inbox.problems[platform] = error.message;
    }
  }
  const known = new Set(inbox.items.map((i) => i.key));
  const added = fresh.filter((i, index) => !known.has(i.key) && fresh.findIndex((x) => x.key === i.key) === index);
  if (added.length) await draftAll(added, inbox, options.provider);
  if (added.length || changed) {
    inbox.items = mergeItems(inbox.items, added);
    await save(inbox);
  }
}

function newItem(platform: Platform, item: Incoming): InboxItem {
  return {
    ...item,
    text: item.text.slice(0, 2000),
    key: `${platform}:${item.id}`.slice(0, 300),
    platform,
    category: "other",
    draft: "",
    why: "",
    status: "new",
  };
}

/* ---------- Drafting ---------- */

const SYSTEM = `You answer comments and direct messages on a small business's social accounts, as the owner, in the owner's own voice.
For each one: sort it, say in a few words why, and write the reply the owner would send.

Categories:
- lead: wants to book, hire or buy, or asks about prices, packages, dates or availability
- question: any other real question
- thanks: kind words, compliments, congratulations
- other: anything else worth an answer
- spam: promotion offers, follower selling, scams, bots, or nothing to answer

Replies:
- Sound like the owner (YOUR VOICE below). Comments: one or two short sentences. Messages: up to four.
- Never make up prices, dates, availability, places or facts. For a lead, thank them warmly, show interest in what they're planning, and ask one question that moves it forward (their date, place, or what they have in mind), or say you'll send details.
- Answer in the language they wrote in. No hashtags. At most one emoji, and only if the owner uses them.
- Spam gets an empty reply.

Answer with JSON only: {"replies":[{"n":1,"category":"lead","why":"asks if June 14 is free","reply":"..."}]}`;

/** A stand-in shoot, so the owner's voice and learned preferences apply as they do to posts. */
function voiceProject(): Project {
  const now = new Date().toISOString();
  return { id: "replies", name: "Replies", createdAt: now, updatedAt: now, details: [], notes: [], photos: [], narrative: null, carousel: null, blog: null };
}

export function buildRepliesPrompt(items: InboxItem[], examples: Inbox["examples"], owner: string): string {
  const lines = items.map((item, index) => {
    const where = item.kind === "message" ? `direct message on ${PLATFORM_NAMES[item.platform]}` : `comment on ${PLATFORM_NAMES[item.platform]}`;
    const on = item.post?.text ? ` (on the post: "${item.post.text.replace(/\s+/g, " ").slice(0, 160)}")` : "";
    return `R${index + 1}. ${where}${on}, from ${item.from.name}, reply under ${MAX_REPLY_CHARS[item.platform]} characters:\n"${item.text.replace(/\s+/g, " ").slice(0, 800)}"`;
  });
  const shown = examples.length
    ? `\n\nHOW ${owner.toUpperCase()} REALLY ANSWERS (replies they sent, after changing a draft):\n${examples
        .slice(0, 8)
        .map((e) => `- To "${e.theirs.slice(0, 160)}" they wrote: "${e.reply.slice(0, 300)}"`)
        .join("\n")}`
    : "";
  return `The owner: ${owner}.\n\nTO ANSWER:\n${lines.join("\n\n")}${shown}`;
}

/** Reads the AI's answer onto the items. Anything missing stays "other" with no draft, to answer by hand. */
export function applyDrafts(items: InboxItem[], raw: string): void {
  const reply = parseJson(raw);
  const entries = Array.isArray(reply.replies) ? reply.replies : [];
  for (const entry of entries) {
    const e = (typeof entry === "object" && entry !== null ? entry : {}) as Record<string, unknown>;
    const item = items[Number(e.n) - 1];
    if (!item) continue;
    if (isCategory(e.category)) item.category = e.category;
    if (typeof e.why === "string") item.why = e.why.trim().slice(0, 120);
    if (typeof e.reply === "string") item.draft = item.category === "spam" ? "" : e.reply.trim().slice(0, MAX_REPLY_CHARS[item.platform]);
  }
}

async function draftAll(items: InboxItem[], inbox: Inbox, given?: AIProvider): Promise<void> {
  const provider = given ?? (await getProvider());
  const { style } = await writingStyle(voiceProject(), "carousel");
  const owner = await getCreator(DEFAULT_CREATOR_ID)
    .then((c) => c.name.trim() || "the owner")
    .catch(() => "the owner");
  for (let i = 0; i < items.length; i += BATCH) {
    const batch = items.slice(i, i + BATCH);
    try {
      const prompt = buildRepliesPrompt(batch, inbox.examples, owner);
      const raw = await provider.complete({ kind: "replies", system: SYSTEM, user: style ? `${prompt}\n\nYOUR VOICE:\n${style}` : prompt, images: [], size: "small" });
      applyDrafts(batch, raw);
    } catch (error) {
      // Out of AI for today, or the AI is down: they still show, to answer by hand.
      if (!(error instanceof AppError)) console.error(`[replies] drafting failed: ${(error as Error).message?.slice(0, 200)}`);
    }
  }
}

/* ---------- Acting on one ---------- */

function find(inbox: Inbox, key: unknown): InboxItem {
  const item = typeof key === "string" ? inbox.items.find((i) => i.key === key) : undefined;
  if (!item) throw badRequest("That reply isn't here any more.");
  return item;
}

/** Sends a reply (the draft, or the person's own words). */
export async function sendReply(key: unknown, text: unknown): Promise<RepliesView> {
  await requireFeature("replies");
  const inbox = await load();
  const item = find(inbox, key);
  if (item.status === "sent") throw badRequest("You've already answered this one.");
  const words = typeof text === "string" ? text.trim() : "";
  if (!words) throw badRequest("Write a reply first.");
  if ([...words].length > MAX_REPLY_CHARS[item.platform]) {
    throw badRequest(`${PLATFORM_NAMES[item.platform]} takes ${MAX_REPLY_CHARS[item.platform]} characters in a reply.`);
  }
  const provider = providerFor(item.platform);
  if (!provider.sendReply) throw badRequest(`${PLATFORM_NAMES[item.platform]} doesn't let apps reply.`);
  const connection = await connectionFor(item.platform);
  if (!connection) throw badRequest(`Connect ${PLATFORM_NAMES[item.platform]} again in Settings to reply.`);
  try {
    const sent = await provider.sendReply(connection, item, words);
    item.status = "sent";
    item.sent = { text: words, at: new Date().toISOString(), url: sent.url };
  } catch (error) {
    if (error instanceof PlatformError) throw new AppError(error.retry ? 503 : 400, "PLATFORM_REFUSED", error.message);
    throw error;
  }
  inbox.examples = learnFromSent(inbox.examples, item.text, item.draft, words);
  await save(inbox);
  return view(inbox);
}

/** Puts one aside (or back). */
export async function setSkipped(key: unknown, skipped: boolean): Promise<RepliesView> {
  await requireFeature("replies");
  const inbox = await load();
  const item = find(inbox, key);
  if (item.status !== "sent") item.status = skipped ? "skipped" : "new";
  await save(inbox);
  return view(inbox);
}

const HINTS: Record<string, string> = {
  shorter: "Make it shorter.",
  warmer: "Make it warmer and more personal.",
  formal: "Make it a little more professional.",
  again: "Write a different reply.",
};

/** Writes the draft again, optionally shorter, warmer or more formal. */
export async function redraft(key: unknown, hint: unknown, options: { provider?: AIProvider } = {}): Promise<RepliesView> {
  await requireFeature("replies");
  const inbox = await load();
  const item = find(inbox, key);
  const ask = HINTS[typeof hint === "string" ? hint : "again"] ?? HINTS.again;
  const provider = options.provider ?? (await getProvider());
  const { style } = await writingStyle(voiceProject(), "carousel");
  const owner = await getCreator(DEFAULT_CREATOR_ID)
    .then((c) => c.name.trim() || "the owner")
    .catch(() => "the owner");
  const prompt = `${buildRepliesPrompt([item], inbox.examples, owner)}\n\nTHE LAST DRAFT: "${item.draft}"\n${ask}`;
  const copy = { ...item };
  applyDrafts([copy], await provider.complete({ kind: "replies", system: SYSTEM, user: style ? `${prompt}\n\nYOUR VOICE:\n${style}` : prompt, images: [], size: "small" }));
  item.draft = copy.draft || item.draft;
  await save(inbox);
  return view(inbox);
}

/** How many people are waiting on an answer, for Home and the menu. Never throws. */
export async function waitingCount(): Promise<{ waiting: number; leads: number }> {
  try {
    const inbox = await load();
    const waiting = inbox.items.filter((i) => i.status === "new" && i.category !== "spam");
    return { waiting: waiting.length, leads: waiting.filter((i) => i.category === "lead").length };
  } catch {
    return { waiting: 0, leads: 0 };
  }
}

export { PLATFORMS };
