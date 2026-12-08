import { waitUntilReady } from "./meta";
import type { Incoming } from "../inbox";
import type { PostResults } from "../results";
import { after, call, credentials, defined, earlierPost, expiresIn, expiresWithin, field, form, insightValues, isoTime, need } from "./http";
import type { Connection, EarlierPost, OutgoingPost, Published, SocialProvider, Tokens } from "./types";

/**
 * Threads, through Meta's Threads API. Sign-ins last 60 days and are
 * renewed when less than 10 days are left. Set up in docs/publishing.md.
 */

const NAME = "Threads";
const app = () => credentials("THREADS_APP_ID", "THREADS_APP_SECRET");
const api = (path: string, params: Record<string, string> = {}) =>
  `https://graph.threads.com/v1.0/${path}${Object.keys(params).length ? `?${new URLSearchParams(params)}` : ""}`;

export const THREADS_SCOPES = ["threads_basic", "threads_content_publish", "threads_read_replies", "threads_manage_replies", "threads_manage_insights"];

export const threads: SocialProvider = {
  platform: "threads",
  configured: () => app() !== null,

  authorizeUrl({ state, redirectUri }) {
    const { id } = need(app(), NAME);
    const query = new URLSearchParams({ client_id: id, redirect_uri: redirectUri, scope: THREADS_SCOPES.join(","), response_type: "code", state });
    return `https://threads.com/oauth/authorize?${query}`;
  },

  async finishConnect({ code, redirectUri }) {
    const { id, secret } = need(app(), NAME);
    const short = await call(
      NAME,
      "https://graph.threads.com/oauth/access_token",
      form({ client_id: id, client_secret: secret, grant_type: "authorization_code", redirect_uri: redirectUri, code }),
    );
    const long = await call(
      NAME,
      `https://graph.threads.com/access_token?${new URLSearchParams({ grant_type: "th_exchange_token", client_secret: secret, access_token: field(short.body, "access_token", NAME) })}`,
    );
    const tokens: Tokens = { access: field(long.body, "access_token", NAME), expiresAt: expiresIn((long.body as Record<string, unknown>).expires_in) };
    const me = await call(NAME, api("me", { fields: "id,username,name", access_token: tokens.access }));
    const username = field(me.body, "username", NAME);
    const name = (me.body as Record<string, unknown>).name;
    return { account: { id: field(me.body, "id", NAME), name: typeof name === "string" && name ? name : `@${username}`, handle: `@${username}` }, tokens };
  },

  async refresh({ tokens }) {
    if (!expiresWithin(tokens.expiresAt, 10)) return null;
    const { body } = await call(
      NAME,
      `https://graph.threads.com/refresh_access_token?${new URLSearchParams({ grant_type: "th_refresh_token", access_token: tokens.access })}`,
    );
    return { access: field(body, "access_token", NAME), expiresAt: expiresIn((body as Record<string, unknown>).expires_in) };
  },

  async publish({ account, tokens }: Connection, post: OutgoingPost): Promise<Published> {
    const token = tokens.access;
    const make = async (params: Record<string, string>) =>
      field((await call(NAME, api(`${account.id}/threads`), form({ ...params, access_token: token }))).body, "id", NAME);
    const ready = (id: string) => waitUntilReady(NAME, (c) => api(c, { fields: "status", access_token: token }), id, "status");

    let container: string;
    if (post.photos.length === 0) container = await make({ media_type: "TEXT", text: post.text });
    else if (post.photos.length === 1) {
      container = await make({ media_type: "IMAGE", image_url: post.photos[0].url, text: post.text, ...(post.photos[0].alt ? { alt_text: post.photos[0].alt } : {}) });
    } else {
      const children: string[] = [];
      for (const photo of post.photos.slice(0, 10)) {
        children.push(await make({ media_type: "IMAGE", image_url: photo.url, is_carousel_item: "true", ...(photo.alt ? { alt_text: photo.alt } : {}) }));
      }
      for (const child of children) await ready(child);
      container = await make({ media_type: "CAROUSEL", children: children.join(","), text: post.text });
    }
    await ready(container);
    const published = await call(NAME, api(`${account.id}/threads_publish`), form({ creation_id: container, access_token: token }));
    const id = field(published.body, "id", NAME);
    const link = await call(NAME, api(id, { fields: "permalink", access_token: token })).catch(() => null);
    const permalink = (link?.body as Record<string, unknown> | null)?.permalink;
    return { id, url: typeof permalink === "string" ? permalink : null };
  },

  async fetchIncoming({ account, tokens }: Connection, since: string): Promise<Incoming[]> {
    const token = tokens.access;
    const own = account.handle?.replace(/^@/, "").toLowerCase();
    const out: Incoming[] = [];
    const posts = await call(NAME, api(`${account.id}/threads`, { fields: "id,text,permalink", limit: "15", access_token: token }));
    for (const post of (posts.body as { data?: Record<string, unknown>[] } | null)?.data ?? []) {
      const replies = await call(NAME, api(`${post.id}/replies`, { fields: "id,text,username,timestamp", access_token: token }));
      for (const r of (replies.body as { data?: Record<string, unknown>[] } | null)?.data ?? []) {
        const at = isoTime(r.timestamp);
        const username = String(r.username ?? "");
        if (!after(at, since) || username.toLowerCase() === own || !r.text) continue;
        out.push({
          id: String(r.id),
          kind: "comment",
          from: { id: username, name: `@${username}`, handle: `@${username}` },
          text: String(r.text),
          at,
          post: { id: String(post.id), text: String(post.text ?? "").slice(0, 300), url: typeof post.permalink === "string" ? post.permalink : null },
          replyTo: { post: String(r.id) },
        });
      }
    }
    return out;
  },

  async sendReply(connection: Connection, item: Incoming, text: string): Promise<Published> {
    const { account, tokens } = connection;
    const made = await call(NAME, api(`${account.id}/threads`), form({ media_type: "TEXT", text, reply_to_id: item.replyTo.post ?? item.id, access_token: tokens.access }));
    const container = field(made.body, "id", NAME);
    await waitUntilReady(NAME, (c) => api(c, { fields: "status", access_token: tokens.access }), container, "status");
    const published = await call(NAME, api(`${account.id}/threads_publish`), form({ creation_id: container, access_token: tokens.access }));
    return { id: field(published.body, "id", NAME), url: item.post?.url ?? null };
  },

  async fetchResults({ tokens }: Connection, externalId: string): Promise<PostResults> {
    const { body } = await call(NAME, api(`${externalId}/insights`, { metric: "views,likes,replies,reposts,quotes,shares", access_token: tokens.access }));
    const m = insightValues(body);
    const shared = m.reposts === undefined && m.quotes === undefined && m.shares === undefined ? undefined : (m.reposts ?? 0) + (m.quotes ?? 0) + (m.shares ?? 0);
    return defined({ views: m.views, likes: m.likes, comments: m.replies, shares: shared });
  },

  async fetchEarlierPosts({ tokens }: Connection, limit: number): Promise<EarlierPost[]> {
    const { body } = await call(NAME, api("me/threads", { fields: "id,text,permalink,timestamp", limit: String(limit), access_token: tokens.access }));
    return ((body as { data?: Record<string, unknown>[] } | null)?.data ?? [])
      .map((p) => earlierPost(p.id, p.text, p.permalink, p.timestamp))
      .filter((p): p is EarlierPost => p !== null);
  },
};
