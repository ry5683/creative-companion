/**
 * Testimonials: a client's kind words, turned into a post.
 *
 * 1. Once a client has approved every post on a review link (lib/review.ts),
 *    their page asks for a few words about working with the photographer,
 *    and whether they may be quoted. Saying no keeps the words for the
 *    photographer only.
 * 2. After they send them, the page nudges them toward the photographer's
 *    Google review page (set beside Client review on the shoot page), since
 *    Google reviews are what brings new clients from search and Maps.
 * 3. On the shoot page, words they may be quoted in become a quote post in
 *    one tap: a new shoot, "Kind words: <shoot>", with the shoot's photos,
 *    written around the quote, word for word (lib/testimonialServer.ts).
 *
 * Pure: the server, both pages and tests use it.
 */

/** A client's words on a quote post: who said them, and the shoot they were about. */
export interface Testimonial {
  quote: string;
  /** The client's name as they typed it, or empty. */
  name: string;
  /** The shoot the words were about. */
  shoot: string;
  /** That shoot's id, when it is still in the app. */
  fromProjectId?: string;
}

/** The most words a quote post carries (the same room as a review comment). */
export const MAX_QUOTE = 1000;

/** Places a Google review link can point: Google's own review and Maps addresses. */
const GOOGLE_HOSTS = /^(?:g\.page|maps\.app\.goo\.gl|(?:www\.|search\.|maps\.|business\.)?google\.[a-z.]{2,6})$/i;

/**
 * Reads a Google review link the photographer pasted ("https://g.page/r/…/review",
 * a search.google.com "writereview" link, or a Maps share link). Only
 * Google's own addresses are kept, so the link shown to a client can't be
 * pointed anywhere else. Returns null for anything else.
 */
export function readGoogleReviewLink(value: unknown): string | null {
  if (typeof value !== "string" || !value.trim() || value.length > 500) return null;
  let url: URL;
  try {
    url = new URL(value.trim());
  } catch {
    return null;
  }
  if (url.protocol !== "https:" || url.username || url.password || url.port) return null;
  return GOOGLE_HOSTS.test(url.hostname) ? url.href : null;
}

/** Reads a saved testimonial. Anything malformed reads as none. */
export function readTestimonial(value: unknown): Testimonial | undefined {
  if (!value || typeof value !== "object") return undefined;
  const v = value as Record<string, unknown>;
  const quote = typeof v.quote === "string" ? v.quote.trim().slice(0, MAX_QUOTE) : "";
  if (!quote) return undefined;
  return {
    quote,
    name: typeof v.name === "string" ? v.name.trim().slice(0, 60) : "",
    shoot: typeof v.shoot === "string" ? v.shoot.trim().slice(0, 120) : "",
    ...(typeof v.fromProjectId === "string" && v.fromProjectId ? { fromProjectId: v.fromProjectId } : {}),
  };
}

/**
 * For the writer (buildContext): the client's words, to be quoted exactly.
 * The rest of the post frames them; nothing is added to what the client said.
 */
export function testimonialForWriter(project: { testimonial?: Testimonial }): string {
  const t = project.testimonial;
  if (!t) return "";
  return `CLIENT'S KIND WORDS (the client wrote these about working with the photographer, and agreed to be quoted)
"${t.quote.replace(/\s+/g, " ")}"${t.name ? `\n- ${t.name}` : ""}
- This post is built around these words. Quote them word for word, inside quotation marks, at the start of the caption. Never change, shorten, correct or add to them.${
    t.name ? ` Credit them to ${t.name}.` : " Credit them to the client, without a name."
  }
- Around the quote, a sentence or two from the photographer at most: thanks, and what the shoot was. Never claim more than the client said.`;
}
