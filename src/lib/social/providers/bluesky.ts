import type { Incoming } from "../inbox";
import type { PostResults } from "../results";
import { isPublicHttps } from "../../publicAddress";
import { after, bearer, call, count, defined, earlierPost, isoTime, json, photoBytes } from "./http";
import { PlatformError, type ConnectedAccount, type Connection, type OutgoingPost, type Published, type SocialProvider, type Tokens, type EarlierPost } from "./types";

/**
 * Bluesky, with an app password: the person makes one in Bluesky
 * (Settings, Privacy and security, App passwords) and pastes it here once.
 * The password itself is never stored, only the session Bluesky gives
 * back, which is renewed as it runs out. Needs no setup by the founder.
 */

const NAME = "Bluesky";
const ENTRYWAY = "https://bsky.social";
const APPVIEW = "https://public.api.bsky.app";
/** Bluesky refuses images over 1,000,000 bytes. */
export const BLUESKY_MAX_IMAGE_BYTES = 1_000_000;

/** When a session token stops working, read from the token itself. */
function jwtExpiry(token: string): string | null {
  try {
    const payload = JSON.parse(Buffer.from(token.split(".")[1] ?? "", "base64url").toString("utf8")) as { exp?: number };
    return typeof payload.exp === "number" ? new Date(payload.exp * 1000).toISOString() : null;
  } catch {
    return null;
  }
}

/** The person's own server (their "PDS"), from the session's DID document. */
function serverOf(body: Record<string, unknown>): string {
  const services = (body.didDoc as { service?: { id?: string; serviceEndpoint?: string }[] } | undefined)?.service ?? [];
  const pds = services.find((s) => s.id === "#atproto_pds")?.serviceEndpoint;
  return isPublicHttps(pds) ? pds.replace(/\/+$/, "") : ENTRYWAY;
}

/**
 * Calls the person's own server. Its address is stored with their account,
 * so it is checked on every call, and it may not send us on to another address.
 */
async function callServer(account: ConnectedAccount, method: string, init: RequestInit = {}) {
  const server = account.extra?.server ?? ENTRYWAY;
  if (!isPublicHttps(server)) throw new PlatformError("That Bluesky server's address can't be used. Connect Bluesky again in Settings.", { reconnect: true });
  return call(NAME, `${server}/xrpc/${method}`, { ...init, redirect: "error" });
}

function sessionTokens(body: Record<string, unknown>): Tokens {
  const access = String(body.accessJwt ?? "");
  const refresh = String(body.refreshJwt ?? "");
  if (!access || !refresh) throw new PlatformError("Bluesky sent back something unexpected. Please try again.");
  return { access, refresh, expiresAt: jwtExpiry(access) };
}

/**
 * Links and hashtags as Bluesky "facets", so they're clickable. Bluesky
 * counts positions in UTF-8 bytes, not characters.
 */
export function facets(text: string): unknown[] {
  const bytes = (s: string) => Buffer.byteLength(s, "utf8");
  const out: unknown[] = [];
  for (const m of text.matchAll(/https?:\/\/[^\s)]+[^\s).,!?;:'"]/g)) {
    const start = bytes(text.slice(0, m.index));
    out.push({ index: { byteStart: start, byteEnd: start + bytes(m[0]) }, features: [{ $type: "app.bsky.richtext.facet#link", uri: m[0] }] });
  }
  for (const m of text.matchAll(/(^|\s)#([\p{L}\p{N}_]{1,64})/gu)) {
    const at = (m.index ?? 0) + m[1].length;
    const start = bytes(text.slice(0, at));
    out.push({ index: { byteStart: start, byteEnd: start + bytes(`#${m[2]}`) }, features: [{ $type: "app.bsky.richtext.facet#tag", tag: m[2] }] });
  }
  return out;
}

export const bluesky: SocialProvider = {
  platform: "bluesky",
  configured: () => true,

  async connectWithPassword(handle, password) {
    const identifier = handle.trim().replace(/^@/, "");
    if (!identifier || !password.trim()) throw new PlatformError("Type your Bluesky handle and an app password.");
    let body: Record<string, unknown>;
    try {
      body = (await call(NAME, `${ENTRYWAY}/xrpc/com.atproto.server.createSession`, json({ identifier, password: password.trim() }))).body as Record<string, unknown>;
    } catch (error) {
      if (error instanceof PlatformError && !error.retry) {
        throw new PlatformError("Bluesky didn't accept that handle and app password. Check both, and use an app password, not your main one.");
      }
      throw error;
    }
    const did = String(body.did ?? "");
    const shown = String(body.handle ?? identifier);
    const profile = await call(NAME, `${APPVIEW}/xrpc/app.bsky.actor.getProfile?${new URLSearchParams({ actor: did })}`).catch(() => null);
    const displayName = (profile?.body as { displayName?: string } | null)?.displayName;
    return {
      account: { id: did, name: displayName || `@${shown}`, handle: `@${shown}`, extra: { server: serverOf(body) } },
      tokens: sessionTokens(body),
    };
  },

  async refresh({ account, tokens }) {
    if (tokens.expiresAt && Date.parse(tokens.expiresAt) - Date.now() > 5 * 60_000) return null;
    if (!tokens.refresh) return null;
    const { body } = await callServer(account, "com.atproto.server.refreshSession", { method: "POST", headers: bearer(tokens.refresh) });
    return sessionTokens(body as Record<string, unknown>);
  },

  async publish({ account, tokens }: Connection, post: OutgoingPost): Promise<Published> {
    const images: unknown[] = [];
    for (const photo of post.photos.slice(0, 4)) {
      const { bytes, type } = await photoBytes(NAME, photo.url);
      if (bytes.byteLength > BLUESKY_MAX_IMAGE_BYTES) throw new PlatformError("A photo is too large for Bluesky (1 MB at most). Schedule it again from the shoot.");
      const { body } = await callServer(account, "com.atproto.repo.uploadBlob", {
        method: "POST",
        headers: { ...bearer(tokens.access), "Content-Type": type },
        body: Buffer.from(bytes),
      });
      const blob = (body as { blob?: unknown } | null)?.blob;
      if (!blob) throw new PlatformError("Bluesky didn't take a photo. It will be tried again.", { retry: true });
      images.push({ alt: photo.alt ?? "", image: blob });
    }
    const record = {
      $type: "app.bsky.feed.post",
      text: post.text,
      createdAt: new Date().toISOString(),
      langs: ["en"],
      facets: facets(post.text),
      ...(images.length ? { embed: { $type: "app.bsky.embed.images", images } } : {}),
    };
    const { body } = await callServer(
      account,
      "com.atproto.repo.createRecord",
      json({ repo: account.id, collection: "app.bsky.feed.post", record }, bearer(tokens.access)),
    );
    const uri = String((body as { uri?: string } | null)?.uri ?? "");
    if (!uri) throw new PlatformError("Bluesky didn't confirm the post. Check Bluesky before trying again.");
    const rkey = uri.split("/").pop();
    const handle = account.handle?.replace(/^@/, "") ?? account.id;
    return { id: uri, url: rkey ? `https://bsky.app/profile/${handle}/post/${rkey}` : null };
  },

  async fetchIncoming({ account, tokens }: Connection, since: string): Promise<Incoming[]> {
    const { body } = await callServer(account, "app.bsky.notification.listNotifications?limit=50", { headers: bearer(tokens.access) });
    const out: Incoming[] = [];
    for (const n of (body as { notifications?: Record<string, unknown>[] } | null)?.notifications ?? []) {
      if (!["reply", "mention", "quote"].includes(String(n.reason))) continue;
      const author = (n.author ?? {}) as { did?: string; handle?: string; displayName?: string };
      const record = (n.record ?? {}) as { text?: string; reply?: { root?: { uri?: string; cid?: string } } };
      const at = isoTime(n.indexedAt);
      if (!after(at, since) || author.did === account.id || !record.text) continue;
      const root = record.reply?.root;
      out.push({
        id: String(n.uri),
        kind: "comment",
        from: { id: String(author.did ?? ""), name: author.displayName || `@${author.handle ?? "someone"}`, handle: author.handle ? `@${author.handle}` : null },
        text: record.text,
        at,
        replyTo: {
          uri: String(n.uri),
          cid: String(n.cid),
          rootUri: root?.uri ?? String(n.uri),
          rootCid: root?.cid ?? String(n.cid),
        },
      });
    }
    return out;
  },

  async sendReply({ account, tokens }: Connection, item: Incoming, text: string): Promise<Published> {
    const { uri, cid, rootUri, rootCid } = item.replyTo;
    if (!uri || !cid) throw new PlatformError("Bluesky didn't say which post to answer.");
    const record = {
      $type: "app.bsky.feed.post",
      text,
      createdAt: new Date().toISOString(),
      langs: ["en"],
      facets: facets(text),
      reply: { root: { uri: rootUri || uri, cid: rootCid || cid }, parent: { uri, cid } },
    };
    const { body } = await callServer(account, "com.atproto.repo.createRecord", json({ repo: account.id, collection: "app.bsky.feed.post", record }, bearer(tokens.access)));
    const made = String((body as { uri?: string } | null)?.uri ?? "");
    const handle = account.handle?.replace(/^@/, "") ?? account.id;
    return { id: made, url: made ? `https://bsky.app/profile/${handle}/post/${made.split("/").pop()}` : null };
  },

  async fetchResults(_connection: Connection, externalId: string): Promise<PostResults> {
    // Counts on Bluesky are public: no sign-in needed.
    const { body } = await call(NAME, `${APPVIEW}/xrpc/app.bsky.feed.getPosts?${new URLSearchParams({ uris: externalId })}`);
    const post = ((body as { posts?: Record<string, unknown>[] } | null)?.posts ?? [])[0] ?? {};
    const reposts = count(post.repostCount);
    const quotes = count(post.quoteCount);
    return defined({
      likes: count(post.likeCount),
      comments: count(post.replyCount),
      shares: reposts === undefined && quotes === undefined ? undefined : (reposts ?? 0) + (quotes ?? 0),
    });
  },

  async fetchEarlierPosts({ account }: Connection, limit: number): Promise<EarlierPost[]> {
    // Public posts: read from the public view, without the sign-in. Reposts and replies are left out.
    const params = new URLSearchParams({ actor: account.id, limit: String(Math.min(limit, 100)), filter: "posts_no_replies" });
    const { body } = await call(NAME, `${APPVIEW}/xrpc/app.bsky.feed.getAuthorFeed?${params}`);
    const handle = account.handle?.replace(/^@/, "") ?? account.id;
    type Item = { reason?: unknown; post?: { uri?: string; record?: { text?: unknown; createdAt?: unknown }; likeCount?: unknown; replyCount?: unknown } };
    return ((body as { feed?: Item[] } | null)?.feed ?? [])
      .filter((item) => !item.reason && item.post?.uri)
      .map(({ post }) =>
        earlierPost(post!.uri, post!.record?.text, `https://bsky.app/profile/${handle}/post/${post!.uri!.split("/").pop()}`, post!.record?.createdAt, post!.likeCount, post!.replyCount),
      )
      .filter((p): p is EarlierPost => p !== null);
  },
};
