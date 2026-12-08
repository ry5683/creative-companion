/**
 * Replies in your voice (Studio): comments and messages from connected
 * accounts, each sorted by what it is (someone asking to book, a question,
 * kind words...) with a reply already drafted in the person's voice, to
 * send with one tap.
 *
 * Plain data and rules with no server code, so the page and the server
 * share them. Nothing here is about photography: "someone asking to book"
 * is a lead for a café, a salon or a studio alike.
 */
import type { Platform } from "./accounts";

/** What someone wrote, sorted by what it needs. */
export type ReplyCategory = "lead" | "question" | "thanks" | "other" | "spam";

export const CATEGORY_NAMES: Record<ReplyCategory, string> = {
  lead: "Asking to book or buy",
  question: "Questions",
  thanks: "Kind words",
  other: "Everything else",
  spam: "Probably spam",
};

/** The order the page shows them in: people who might become customers first. */
export const CATEGORY_ORDER: ReplyCategory[] = ["lead", "question", "thanks", "other", "spam"];

export type ReplyStatus = "new" | "sent" | "skipped";

/** One comment or message, as the platform gave it. */
export interface Incoming {
  /** The platform's id for it. */
  id: string;
  kind: "comment" | "message";
  /** Who wrote it. */
  from: { id: string; name: string; handle: string | null };
  text: string;
  at: string;
  /** The post it's on (comments), for context. */
  post?: { id: string; text: string; url: string | null };
  /** What the platform needs to answer it: a conversation or a recipient, a Bluesky post's ids. */
  replyTo: Record<string, string>;
}

export interface InboxItem extends Incoming {
  /** "<platform>:<id>", unique across platforms. */
  key: string;
  platform: Platform;
  category: ReplyCategory;
  /** The reply written in the person's voice, ready to send. */
  draft: string;
  /** Why it was sorted this way, in a few words ("asks about dates in June"). */
  why: string;
  status: ReplyStatus;
  /** What was actually sent, and when. */
  sent?: { text: string; at: string; url?: string | null };
}

export interface Inbox {
  items: InboxItem[];
  /** When each platform was last read. */
  checkedAt: Partial<Record<Platform, string>>;
  /** Replies the person sent after changing the draft: how they really answer, shown to the AI as examples. */
  examples: { theirs: string; reply: string }[];
  /** Why a platform couldn't be read last time, in plain words. */
  problems: Partial<Record<Platform, string>>;
}

export const emptyInbox = (): Inbox => ({ items: [], checkedAt: {}, examples: [], problems: {} });

/** Most items kept: old answered ones go first. */
export const MAX_ITEMS = 300;
/** Most examples of the person's own replies kept. */
export const MAX_EXAMPLES = 12;
/** A platform is read again at most this often. */
export const CHECK_EVERY_MS = 2 * 60_000;
/** Only things written in the last two weeks are fetched. */
export const LOOK_BACK_DAYS = 14;
/** Longest reply that can be sent. Every platform takes at least this many characters (Bluesky's 300). */
export const MAX_REPLY_CHARS: Record<Platform, number> = { instagram: 2200, facebook: 8000, threads: 500, bluesky: 300, x: 280, linkedin: 1250, pinterest: 500, google: 1500 };

export function isCategory(value: unknown): value is ReplyCategory {
  return typeof value === "string" && (CATEGORY_ORDER as string[]).includes(value);
}

/** New first within each category, categories in CATEGORY_ORDER; answered ones last. */
export function sortItems(items: InboxItem[]): InboxItem[] {
  const rank = (i: InboxItem) => (i.status === "new" ? 0 : 1) * 10 + CATEGORY_ORDER.indexOf(i.category);
  return items.slice().sort((a, b) => rank(a) - rank(b) || b.at.localeCompare(a.at));
}

/**
 * Adds newly fetched items, keeping what's already there (with its draft
 * and status), and drops the oldest answered ones over MAX_ITEMS.
 */
export function mergeItems(existing: InboxItem[], incoming: InboxItem[]): InboxItem[] {
  const known = new Set(existing.map((i) => i.key));
  const merged = [...existing, ...incoming.filter((i) => !known.has(i.key))];
  if (merged.length <= MAX_ITEMS) return merged;
  const done = merged.filter((i) => i.status !== "new").sort((a, b) => a.at.localeCompare(b.at));
  const drop = new Set(done.slice(0, merged.length - MAX_ITEMS).map((i) => i.key));
  return merged.filter((i) => !drop.has(i.key)).slice(-MAX_ITEMS);
}

/** Keeps the person's own way of answering, newest first, when they changed the draft before sending. */
export function learnFromSent(examples: Inbox["examples"], theirs: string, draft: string, sent: string): Inbox["examples"] {
  const norm = (s: string) => s.replace(/\s+/g, " ").trim().toLowerCase();
  if (!sent.trim() || norm(sent) === norm(draft)) return examples;
  return [{ theirs: theirs.slice(0, 400), reply: sent.slice(0, 600) }, ...examples].slice(0, MAX_EXAMPLES);
}

/** "3 people asking to book", for the top of the page and Home. */
export function headline(items: InboxItem[]): string {
  const waiting = items.filter((i) => i.status === "new" && i.category !== "spam");
  const leads = waiting.filter((i) => i.category === "lead").length;
  if (waiting.length === 0) return "You're all caught up.";
  const people = (n: number) => (n === 1 ? "1 person" : `${n} people`);
  if (leads) return `${people(leads)} asking to book or buy${waiting.length > leads ? `, and ${waiting.length - leads} more to answer` : ""}.`;
  return `${waiting.length} ${waiting.length === 1 ? "reply" : "replies"} ready for you to check.`;
}
