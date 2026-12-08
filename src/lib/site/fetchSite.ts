import { lookup as dnsLookup, type LookupAddress } from "node:dns";
import http from "node:http";
import https from "node:https";
import { isIP, type LookupFunction } from "node:net";
import { AppError } from "../errors";
import { announcedFeeds, parseFeed, USUAL_FEEDS, type FeedPost } from "./feed";
import { isPrivateAddress, normalizeAddress, parseSite, stylesheetLinks, type SiteInfo } from "./read";

/**
 * Fetches a person's website on the server (browsers can't read other
 * sites) and reads its look. Every connection is checked where it is made:
 * the address the name resolves to must be public, so a site can't point
 * the server at itself, the local network or a cloud metadata address, even
 * by changing its DNS between checks or by redirecting.
 */

const TIMEOUT_MS = 6000;
const MAX_HTML = 1_500_000;
const MAX_CSS = 400_000;
const MAX_SHEETS = 3;
const MAX_REDIRECTS = 4;
const MAX_FEED = 3_000_000;
/** Feed addresses tried at most, so a site without one costs a few quick requests, not dozens. */
const MAX_FEED_TRIES = 4;

const unreachable = (host: string) => new AppError(422, "SITE_UNREACHABLE", `I couldn't open ${host}. Check the address, or upload a screenshot of a post on your blog instead.`);

/** Resolves like dns.lookup, but refuses private and reserved addresses. */
export const publicLookup: LookupFunction = (hostname, options, callback) => {
  dnsLookup(hostname, { ...options, all: true }, (err, addresses) => {
    if (err) return callback(err, "", 4);
    const list = (addresses as LookupAddress[]).filter((a) => !isPrivateAddress(a.address));
    if (!list.length || list.length !== (addresses as LookupAddress[]).length) {
      return callback(Object.assign(new Error("private address"), { code: "EPRIVATE" }), "", 4);
    }
    if (options.all) return (callback as unknown as (e: null, a: LookupAddress[]) => void)(null, list);
    callback(null, list[0].address, list[0].family);
  });
};

interface Got {
  url: URL;
  body: string;
  type: string;
}

function getOnce(url: URL, maxBytes: number, lookup: LookupFunction): Promise<{ status: number; location: string | null; type: string; body: string }> {
  return new Promise((resolve, reject) => {
    const lib = url.protocol === "https:" ? https : http;
    const req = lib.request(
      url,
      {
        method: "GET",
        lookup,
        timeout: TIMEOUT_MS,
        headers: { "User-Agent": "CreativeCompanion-SitePreview/1.0", Accept: "text/html,application/rss+xml,application/atom+xml,application/xml;q=0.9,text/css;q=0.9,*/*;q=0.5", "Accept-Encoding": "identity" },
      },
      (res) => {
        const status = res.statusCode ?? 0;
        const location = typeof res.headers.location === "string" ? res.headers.location : null;
        const type = String(res.headers["content-type"] ?? "");
        if (status >= 300 && status < 400) {
          res.resume();
          return resolve({ status, location, type, body: "" });
        }
        let size = 0;
        const chunks: Buffer[] = [];
        res.on("data", (c: Buffer) => {
          size += c.length;
          if (size > maxBytes) {
            // Enough to read the look; stop downloading.
            chunks.push(c.subarray(0, Math.max(0, c.length - (size - maxBytes))));
            res.destroy();
            return resolve({ status, location, type, body: Buffer.concat(chunks).toString("utf8") });
          }
          chunks.push(c);
        });
        res.on("end", () => resolve({ status, location, type, body: Buffer.concat(chunks).toString("utf8") }));
        res.on("error", reject);
        // Cut off midway (the deadline): settles the request if neither of the above did.
        res.on("close", () => reject(new Error("closed")));
      },
    );
    req.on("timeout", () => req.destroy(new Error("timeout")));
    // A site that trickles bytes would never trip the idle timeout: give the whole request a deadline too.
    const deadline = setTimeout(() => req.destroy(new Error("deadline")), TIMEOUT_MS);
    req.on("close", () => clearTimeout(deadline));
    req.on("error", reject);
    req.end();
  });
}

interface Via {
  lookup: LookupFunction;
  port?: number;
}

async function get(start: URL, maxBytes: number, { lookup, port }: Via): Promise<Got> {
  let url = start;
  for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
    if (url.protocol !== "https:" && url.protocol !== "http:") throw new Error("protocol");
    if (url.port && url.port !== "80" && url.port !== "443" && url.port !== String(port)) throw new Error("port");
    if (url.username || url.password) throw new Error("credentials");
    // An address written as an IP skips the lookup, so check it here (a redirect could point at one).
    const bare = url.hostname.replace(/^\[|\]$/g, "");
    if (isIP(bare) && isPrivateAddress(bare)) throw new Error("private address");
    const r = await getOnce(url, maxBytes, lookup);
    if (r.status >= 300 && r.status < 400 && r.location) {
      url = new URL(r.location, url);
      continue;
    }
    if (r.status < 200 || r.status >= 300) throw new Error(`status ${r.status}`);
    return { url, body: r.body, type: r.type };
  }
  throw new Error("redirects");
}

/**
 * Downloads one public web page (at most `maxBytes`) with the same checks as
 * the site reader: public addresses only, a few redirects, a deadline. Used by
 * the client gallery link (lib/galleryServer.ts). Throws when it can't.
 */
export async function fetchPublicPage(
  address: URL,
  maxBytes = MAX_HTML,
  { lookup = publicLookup, port }: { lookup?: LookupFunction; port?: number } = {},
): Promise<{ url: URL; html: string }> {
  const page = await get(address, maxBytes, { lookup, port });
  if (!/html/i.test(page.type) && !/<html/i.test(page.body.slice(0, 2000))) throw new Error("not a page");
  return { url: page.url, html: page.body };
}

/**
 * Reads the look of the site at an address the person typed. `lookup` and
 * `port` exist for tests (a local server); the app always uses the defaults.
 */
export async function fetchSiteInfo(address: string, { lookup = publicLookup, port }: { lookup?: LookupFunction; port?: number } = {}): Promise<SiteInfo> {
  const host = normalizeAddress(address);
  if (!host) throw new AppError(400, "BAD_ADDRESS", "Type your site's address, like yourstudio.com.");
  let page: Got;
  try {
    page = await get(new URL(`https://${host}${port ? `:${port}` : ""}/`), MAX_HTML, { lookup, port });
  } catch {
    try {
      page = await get(new URL(`http://${host}${port ? `:${port}` : ""}/`), MAX_HTML, { lookup, port });
    } catch {
      throw unreachable(host);
    }
  }
  if (!/html/i.test(page.type) && !/<html/i.test(page.body.slice(0, 2000))) throw unreachable(host);
  // The first few stylesheets from the site itself (theme CSS), not from other services.
  const own = stylesheetLinks(page.body)
    .map((href) => {
      try {
        return new URL(href, page.url);
      } catch {
        return null;
      }
    })
    .filter((u): u is URL => !!u && u.hostname.replace(/^www\./, "") === page.url.hostname.replace(/^www\./, ""))
    .slice(0, MAX_SHEETS);
  const sheets = await Promise.all(own.map((u) => get(u, MAX_CSS, { lookup, port }).then((r) => r.body, () => "")));
  return parseSite(host, page.body, sheets.join("\n"));
}

/**
 * The blog posts on the person's own site, read from its feed, newest
 * first as the feed lists them. Empty when the site has no feed this can
 * find: the blog preview still works, only this extra learning is skipped.
 * Uses the same guarded fetching as fetchSiteInfo.
 */
export async function fetchBlogPosts(address: string, { lookup = publicLookup, port }: { lookup?: LookupFunction; port?: number } = {}): Promise<FeedPost[]> {
  const host = normalizeAddress(address);
  if (!host) return [];
  const origin = `https://${host}${port ? `:${port}` : ""}`;
  let home: Got | null = null;
  for (const scheme of ["https", "http"]) {
    home = await get(new URL(`${scheme}://${host}${port ? `:${port}` : ""}/`), MAX_HTML, { lookup, port }).catch(() => null);
    if (home) break;
  }
  const base = home?.url ?? new URL(origin);
  const tries = [...(home ? announcedFeeds(home.body) : []), ...USUAL_FEEDS]
    .map((href) => {
      try {
        return new URL(href, base);
      } catch {
        return null;
      }
    })
    // Only the person's own site: a feed announced on another service is someone else's words.
    .filter((u): u is URL => !!u && u.hostname.replace(/^www\./, "") === base.hostname.replace(/^www\./, ""));
  const seen = new Set<string>();
  for (const url of tries) {
    if (seen.has(url.href) || seen.size >= MAX_FEED_TRIES) continue;
    seen.add(url.href);
    const feed = await get(url, MAX_FEED, { lookup, port }).catch(() => null);
    const posts = feed ? parseFeed(feed.body) : [];
    if (posts.length) return posts;
  }
  return [];
}
