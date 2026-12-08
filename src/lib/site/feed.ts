/**
 * Reading a person's blog posts from their website's feed (RSS or Atom),
 * so the companion learns how they write blog posts without being asked.
 * Pure functions: the fetching lives in fetchSite.ts on the server.
 *
 * Most site builders publish a feed: WordPress at /feed, Squarespace at
 * /blog?format=rss, Ghost at /rss, Shopify at /blogs/news.atom, and many
 * others announce theirs in the page's <head>.
 */

export interface FeedPost {
  title: string;
  /** The post's words as plain text. */
  text: string;
  url: string | null;
  /** When it was published (ISO), when the feed says. */
  at: string | null;
}

/** Where builders usually put the feed, tried when the page doesn't announce one. */
export const USUAL_FEEDS = ["/feed", "/blog?format=rss", "/rss.xml", "/feed.xml", "/rss", "/atom.xml", "/index.xml", "/blogs/news.atom"];

/** The feed addresses a page announces in its <head>, in the order they appear. */
export function announcedFeeds(html: string): string[] {
  const out: string[] = [];
  for (const tag of html.match(/<link\b[^>]*>/gi) ?? []) {
    if (!/rel\s*=\s*["']?alternate/i.test(tag)) continue;
    if (!/type\s*=\s*["']?application\/(rss|atom)\+xml/i.test(tag)) continue;
    // Comment feeds teach nothing about how the person writes.
    if (/comments/i.test(tag)) continue;
    const href = /href\s*=\s*["']([^"']+)["']/i.exec(tag)?.[1];
    if (href) out.push(decodeEntities(href));
  }
  return out;
}

const NAMED: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " ", rsquo: "’", lsquo: "‘", rdquo: "”", ldquo: "“", hellip: "…", mdash: "—", ndash: "–" };

/** "&amp;" -> "&", "&#8217;" -> "’". */
export function decodeEntities(text: string): string {
  return text.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (whole, code: string) => {
    if (code[0] === "#") {
      const n = code[1] === "x" || code[1] === "X" ? parseInt(code.slice(2), 16) : parseInt(code.slice(1), 10);
      return Number.isFinite(n) && n > 0 && n < 0x110000 ? String.fromCodePoint(n) : whole;
    }
    return NAMED[code.toLowerCase()] ?? whole;
  });
}

/** HTML (as feeds carry it) as plain paragraphs: tags dropped, block ends kept as line breaks. */
export function plainText(html: string): string {
  let raw = html.replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1");
  // Atom often carries HTML escaped ("&lt;p&gt;"): unescape it once so its tags can be dropped.
  if (!/<[a-z/!]/i.test(raw) && /&lt;/i.test(raw)) raw = decodeEntities(raw);
  const text = raw
    .replace(/<(script|style|figure|figcaption)\b[\s\S]*?<\/\1>/gi, " ")
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<\/(p|div|h[1-6]|li|blockquote)>/gi, "\n\n")
    .replace(/<[^>]+>/g, " ");
  return decodeEntities(text)
    .replace(/[ \t\f\v ]+/g, " ")
    .replace(/ *\n */g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

/** The inside of the first <name>…</name> in `xml`, or "". */
function element(xml: string, ...names: string[]): string {
  for (const name of names) {
    const found = new RegExp(`<${name}\\b[^>]*>([\\s\\S]*?)</${name}>`, "i").exec(xml);
    if (found && found[1].trim()) return found[1];
  }
  return "";
}

/** Atom's <link href="…"/>, preferring the one that points at the post itself. */
function atomLink(entry: string): string {
  const tags = entry.match(/<link\b[^>]*>/gi) ?? [];
  const best = tags.find((t) => /rel\s*=\s*["']alternate["']/i.test(t)) ?? tags.find((t) => !/rel\s*=/i.test(t)) ?? "";
  return /href\s*=\s*["']([^"']+)["']/i.exec(best)?.[1] ?? "";
}

/** The posts in an RSS or Atom feed, as plain text, in the feed's order. Empty when it isn't a feed. */
export function parseFeed(xml: string): FeedPost[] {
  if (!/<(rss|feed|rdf:RDF)\b/i.test(xml.slice(0, 4000))) return [];
  const items = xml.match(/<item\b[\s\S]*?<\/item>/gi) ?? xml.match(/<entry\b[\s\S]*?<\/entry>/gi) ?? [];
  return items.map((item) => {
    const body = element(item, "content:encoded", "content", "description", "summary");
    const link = plainText(element(item, "link")) || atomLink(item);
    const when = Date.parse(plainText(element(item, "pubDate", "published", "updated", "dc:date")));
    return {
      title: plainText(element(item, "title")),
      text: plainText(body),
      url: /^https?:\/\//.test(link) ? link : null,
      at: Number.isFinite(when) ? new Date(when).toISOString() : null,
    };
  });
}
