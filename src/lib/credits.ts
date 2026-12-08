import { PLATFORM_RULES, type Platform } from "./platforms";

/**
 * Vendor credits: the planner, florist, venue and everyone else who made
 * the day, credited on every post. Wedding and event work lives on these
 * credits (vendors share posts that tag them), so the app remembers each
 * vendor once and adds the credits itself, the same way every time:
 *
 *   Instagram and Threads   "Planning @rosewoodevents · Flowers @wildstem"
 *   Facebook and LinkedIn   "Planning: Rosewood Events · Flowers: Wild Stem"
 *   X and Bluesky           the same, only when it still fits the post
 *   The blog post           a "Vendors" list, linked to their websites
 *
 * Up to three vendors can be invited as Instagram collaborators (a "Collab"
 * post shows on their profile too). Instagram allows three.
 *
 * This file has no server code: the shoot page, the post previews and the
 * server all use it. The list of vendors remembered across shoots is in
 * lib/vendors.ts.
 */

export interface Credit {
  id: string;
  /** What they did: "Planning", "Flowers", "Venue"... */
  role: string;
  /** Their business name, as it should read in a post. */
  name: string;
  /** Their Instagram username, without the @. Empty when unknown. */
  handle: string;
  /** Their website, for the blog post's credits. Empty when unknown. */
  website: string;
  /** Invite them as an Instagram collaborator on the social post. */
  collab: boolean;
}

/** Instagram takes at most three collaborators on one post. */
export const MAX_COLLABS = 3;
export const MAX_CREDITS = 30;

/** Roles offered as one-tap choices, in the order a wedding usually credits them. */
export const CREDIT_ROLES = [
  "Planning",
  "Venue",
  "Flowers",
  "Hair and makeup",
  "Dress",
  "Suits",
  "Catering",
  "Cake",
  "Music",
  "Officiant",
  "Rentals",
  "Stationery",
  "Videography",
  "Photography",
] as const;

/**
 * Detail labels that name a vendor ("Planner: Rosewood Events"), with the
 * credit role each becomes. Used to offer "Credit them?" for details the
 * photographer already typed.
 */
const ROLE_FOR_LABEL: [RegExp, string][] = [
  [/^(wedding )?plann(er|ing)|coordinator|coordination/i, "Planning"],
  [/^venue/i, "Venue"],
  [/^flor(ist|al)|^flowers/i, "Flowers"],
  [/^(hair|makeup|make-up|hmua|beauty)/i, "Hair and makeup"],
  [/^(dress|gown|bridal shop)/i, "Dress"],
  [/^(suits?|tux)/i, "Suits"],
  [/^cater/i, "Catering"],
  [/^(cake|bakery|desserts?)/i, "Cake"],
  [/^(dj|band|music)/i, "Music"],
  [/^officiant/i, "Officiant"],
  [/^rentals?/i, "Rentals"],
  [/^(stationery|invitations?)/i, "Stationery"],
  [/^video(grapher|graphy)?/i, "Videography"],
];

/** The credit role for a detail's label, or null when the detail isn't about a vendor. */
export function roleForLabel(label: string): string | null {
  const clean = label.trim();
  for (const [pattern, role] of ROLE_FOR_LABEL) if (pattern.test(clean)) return role;
  return null;
}

/**
 * An Instagram username as typed or pasted ("@Wild.Stem", a profile link),
 * cleaned to what Instagram allows: letters, numbers, periods and
 * underscores, at most 30. Empty when nothing usable is left.
 */
export function cleanHandle(value: unknown): string {
  if (typeof value !== "string") return "";
  let text = value.trim();
  const link = /instagram\.com\/([^/?#\s]+)/i.exec(text);
  if (link) text = link[1];
  text = text.replace(/^@+/, "").toLowerCase();
  if (!/^[a-z0-9._]{1,30}$/.test(text)) return "";
  return text;
}

/** A website as typed ("wildstem.com"), as a full https link. Empty when it isn't one. */
export function cleanWebsite(value: unknown): string {
  if (typeof value !== "string") return "";
  const text = value.trim();
  if (!text) return "";
  try {
    const url = new URL(/^https?:\/\//i.test(text) ? text : `https://${text}`);
    if (url.protocol !== "https:" && url.protocol !== "http:") return "";
    if (!url.hostname.includes(".") || url.username || url.password) return "";
    return url.toString().slice(0, 300);
  } catch {
    return "";
  }
}

const words = (value: unknown, max: number) =>
  typeof value === "string" ? value.replace(/\s+/g, " ").trim().slice(0, max) : "";

/**
 * Reads a shoot's credits as the page sends them, keeping only well-formed
 * ones. Credits with no name are dropped, and only the first three
 * collaborators stay invited.
 */
export function readCredits(value: unknown, newId: () => string): Credit[] {
  if (!Array.isArray(value)) return [];
  const out: Credit[] = [];
  let collabs = 0;
  for (const item of value.slice(0, MAX_CREDITS)) {
    const entry = (item && typeof item === "object" ? item : {}) as Record<string, unknown>;
    const name = words(entry.name, 100);
    if (!name) continue;
    const handle = cleanHandle(entry.handle);
    const collab = entry.collab === true && !!handle && collabs < MAX_COLLABS;
    if (collab) collabs += 1;
    out.push({
      id: typeof entry.id === "string" && /^[\w-]{1,64}$/.test(entry.id) ? entry.id : newId(),
      role: words(entry.role, 40),
      name,
      handle,
      website: cleanWebsite(entry.website),
      collab,
    });
  }
  return out;
}

/** Platforms where an @username links to the vendor's Instagram (Threads uses the same names). */
const TAGS_WORK: readonly Platform[] = ["instagram", "threads"];

/** The credits line for a platform, or "" when there are no credits. */
export function creditsLine(credits: readonly Credit[] | undefined, platform: Platform): string {
  const list = (credits ?? []).filter((c) => c.name.trim());
  if (list.length === 0) return "";
  const tags = TAGS_WORK.includes(platform);
  return list
    .map((c) => {
      const who = tags && c.handle ? `@${c.handle}` : c.name;
      if (!c.role) return who;
      return tags ? `${c.role} ${who}` : `${c.role}: ${who}`;
    })
    .join(" · ");
}

/**
 * The words that go to a platform with the credits added at the end. They
 * are added only when the post doesn't already end with them and they still
 * fit the platform's limit (X and Bluesky are short), so the caption the
 * photographer wrote is never cut to make room.
 */
export function withCredits(caption: string, credits: readonly Credit[] | undefined, platform: Platform): string {
  const line = creditsLine(credits, platform);
  const text = caption.trimEnd();
  if (!line || text.endsWith(line)) return caption;
  const next = text ? `${text}\n\n${line}` : line;
  return [...next].length <= PLATFORM_RULES[platform].limit ? next : caption;
}

/** Instagram usernames invited as collaborators, at most three. */
export function collaboratorsOf(credits: readonly Credit[] | undefined): string[] {
  return (credits ?? []).filter((c) => c.collab && c.handle).map((c) => c.handle).slice(0, MAX_COLLABS);
}

/** The blog post's credits, as a Markdown section, or "" when there are none. */
export function creditsMarkdown(credits: readonly Credit[] | undefined): string {
  const list = (credits ?? []).filter((c) => c.name.trim());
  if (list.length === 0) return "";
  const lines = list.map((c) => {
    const name = c.website ? `[${c.name.replace(/[[\]]/g, "")}](${c.website})` : c.name;
    return `- ${c.role ? `${c.role}: ` : ""}${name}`;
  });
  return `## Vendors\n\n${lines.join("\n")}`;
}
