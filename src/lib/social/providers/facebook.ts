import { GRAPH_VERSION } from "./meta";
import type { Incoming } from "../inbox";
import type { PostResults } from "../results";
import { after, call, count, credentials, defined, earlierPost, field, form, isoTime, json, need } from "./http";
import { PlatformError, type Connection, type OutgoingPost, type Published, type SocialProvider, type EarlierPost } from "./types";

/**
 * A Facebook Page, through Facebook Login. Meta only lets apps post to
 * Pages, not to personal profiles. The Page's own sign-in is kept: made
 * from a long-lived sign-in, it doesn't expire unless the person changes
 * their password or removes the app. Set up in docs/publishing.md.
 */

const NAME = "Facebook";
const app = () => credentials("FACEBOOK_APP_ID", "FACEBOOK_APP_SECRET");
const graph = (path: string, params: Record<string, string> = {}) =>
  `https://graph.facebook.com/${GRAPH_VERSION()}/${path}${Object.keys(params).length ? `?${new URLSearchParams(params)}` : ""}`;

export const FACEBOOK_SCOPES = [
  "pages_show_list",
  "pages_manage_posts",
  "pages_read_engagement",
  "pages_read_user_content",
  "pages_manage_engagement",
  "pages_messaging",
  "read_insights",
];

export const facebook: SocialProvider = {
  platform: "facebook",
  configured: () => app() !== null,

  authorizeUrl({ state, redirectUri }) {
    const { id } = need(app(), NAME);
    const query = new URLSearchParams({ client_id: id, redirect_uri: redirectUri, state, response_type: "code", scope: FACEBOOK_SCOPES.join(",") });
    return `https://www.facebook.com/${GRAPH_VERSION()}/dialog/oauth?${query}`;
  },

  async finishConnect({ code, redirectUri }) {
    const { id, secret } = need(app(), NAME);
    const short = await call(NAME, graph("oauth/access_token", { client_id: id, client_secret: secret, redirect_uri: redirectUri, code }));
    const long = await call(
      NAME,
      graph("oauth/access_token", {
        grant_type: "fb_exchange_token",
        client_id: id,
        client_secret: secret,
        fb_exchange_token: field(short.body, "access_token", NAME),
      }),
    );
    const pages = await call(NAME, graph("me/accounts", { fields: "id,name,access_token", access_token: field(long.body, "access_token", NAME) }));
    const list = ((pages.body as { data?: { id?: string; name?: string; access_token?: string }[] } | null)?.data ?? []).filter(
      (p) => p.id && p.access_token,
    );
    if (list.length === 0) {
      throw new PlatformError("No Facebook Page came through. Facebook only lets apps post to Pages: pick your Page when Facebook asks.");
    }
    // The first Page chosen on Facebook's screen. Someone with several picks only the one they want there.
    const page = list[0];
    return { account: { id: page.id!, name: page.name || "Facebook Page", handle: null }, tokens: { access: page.access_token! } };
  },

  async refresh() {
    return null;
  },

  async publish({ account, tokens }: Connection, post: OutgoingPost): Promise<Published> {
    const token = tokens.access;
    const attached: Record<string, string> = {};
    for (const [index, photo] of post.photos.slice(0, 10).entries()) {
      const uploaded = await call(NAME, graph(`${account.id}/photos`), form({ url: photo.url, published: "false", access_token: token }));
      attached[`attached_media[${index}]`] = JSON.stringify({ media_fbid: field(uploaded.body, "id", NAME) });
    }
    const { body } = await call(NAME, graph(`${account.id}/feed`), form({ message: post.text, ...attached, access_token: token }));
    const id = field(body, "id", NAME);
    return { id, url: `https://www.facebook.com/${id}` };
  },

  async fetchIncoming({ account, tokens }: Connection, since: string): Promise<Incoming[]> {
    const token = tokens.access;
    const out: Incoming[] = [];
    const feed = await call(
      NAME,
      graph(`${account.id}/feed`, {
        fields: "id,message,permalink_url,comments.limit(30).order(reverse_chronological){id,message,from,created_time}",
        limit: "15",
        access_token: token,
      }),
    );
    for (const post of (feed.body as { data?: Record<string, unknown>[] } | null)?.data ?? []) {
      const comments = ((post.comments as { data?: Record<string, unknown>[] } | undefined)?.data ?? []) as Record<string, unknown>[];
      for (const c of comments) {
        const from = (c.from ?? {}) as { id?: string; name?: string };
        const at = isoTime(c.created_time);
        if (!after(at, since) || from.id === account.id || !c.message) continue;
        out.push({
          id: String(c.id),
          kind: "comment",
          from: { id: String(from.id ?? ""), name: from.name || "Someone", handle: null },
          text: String(c.message),
          at,
          post: { id: String(post.id), text: String(post.message ?? "").slice(0, 300), url: typeof post.permalink_url === "string" ? post.permalink_url : null },
          replyTo: { comment: String(c.id) },
        });
      }
    }
    try {
      const convos = await call(NAME, graph(`${account.id}/conversations`, { fields: "id,messages.limit(3){id,message,from,created_time}", limit: "25", access_token: token }));
      for (const convo of (convos.body as { data?: { messages?: { data?: Record<string, unknown>[] } }[] } | null)?.data ?? []) {
        const latest = convo.messages?.data?.[0];
        const from = (latest?.from ?? {}) as { id?: string; name?: string };
        const at = isoTime(latest?.created_time);
        if (!latest || !after(at, since) || !from.id || from.id === account.id || !latest.message) continue;
        out.push({ id: String(latest.id), kind: "message", from: { id: from.id, name: from.name || "Someone", handle: null }, text: String(latest.message), at, replyTo: { recipient: from.id } });
      }
    } catch (error) {
      if (error instanceof PlatformError && error.reconnect) throw error;
    }
    return out;
  },

  async sendReply({ account, tokens }: Connection, item: Incoming, text: string): Promise<Published> {
    if (item.replyTo.comment) {
      const { body } = await call(NAME, graph(`${item.replyTo.comment}/comments`), form({ message: text, access_token: tokens.access }));
      return { id: field(body, "id", NAME), url: item.post?.url ?? null };
    }
    if (!item.replyTo.recipient) throw new PlatformError("Facebook didn't say who to answer.");
    const { body } = await call(
      NAME,
      graph(`${account.id}/messages`, { access_token: tokens.access }),
      json({ recipient: { id: item.replyTo.recipient }, messaging_type: "RESPONSE", message: { text } }),
    ).catch((error) => {
      if (error instanceof PlatformError && /24|window|outside/i.test(error.message)) {
        throw new PlatformError("Facebook only allows replies to a message within 24 hours of it. Answer it in Messenger instead.");
      }
      throw error;
    });
    return { id: field(body, "message_id", NAME), url: null };
  },

  async fetchResults({ tokens }: Connection, externalId: string): Promise<PostResults> {
    // Reactions (likes, loves...), comments and shares: Meta keeps changing Page reach numbers, so those are left out.
    const { body } = await call(
      NAME,
      graph(externalId, { fields: "reactions.summary(total_count).limit(0),comments.summary(total_count).limit(0),shares", access_token: tokens.access }),
    );
    const b = (body ?? {}) as { reactions?: { summary?: { total_count?: unknown } }; comments?: { summary?: { total_count?: unknown } }; shares?: { count?: unknown } };
    return defined({ likes: count(b.reactions?.summary?.total_count), comments: count(b.comments?.summary?.total_count), shares: count(b.shares?.count) ?? 0 });
  },

  async fetchEarlierPosts({ account, tokens }: Connection, limit: number): Promise<EarlierPost[]> {
    const { body } = await call(
      NAME,
      graph(`${account.id}/posts`, {
        fields: "id,message,permalink_url,created_time,reactions.summary(total_count),comments.summary(total_count)",
        limit: String(limit),
        access_token: tokens.access,
      }),
    );
    type Row = Record<string, unknown> & { reactions?: { summary?: { total_count?: unknown } }; comments?: { summary?: { total_count?: unknown } } };
    return ((body as { data?: Row[] } | null)?.data ?? [])
      .map((p) => earlierPost(p.id, p.message, p.permalink_url, p.created_time, p.reactions?.summary?.total_count, p.comments?.summary?.total_count))
      .filter((p): p is EarlierPost => p !== null);
  },
};
