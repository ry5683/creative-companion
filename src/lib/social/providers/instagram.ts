import { GRAPH_VERSION, waitUntilReady } from "./meta";
import type { Incoming } from "../inbox";
import type { PostResults } from "../results";
import { after, call, count, credentials, defined, earlierPost, expiresIn, expiresWithin, field, form, insightValues, isoTime, json, need } from "./http";
import { PlatformError, type Connection, type OutgoingPost, type Published, type SocialProvider, type Tokens, type EarlierPost } from "./types";

/**
 * Instagram, through "Instagram API with Instagram Login": the person signs
 * in with their Instagram professional account (Business or Creator), no
 * Facebook Page needed. Set up in docs/publishing.md.
 *
 * Sign-ins last 60 days and are renewed when less than 10 days are left
 * (Instagram allows that once a sign-in is a day old).
 */

const NAME = "Instagram";
const app = () => credentials("INSTAGRAM_APP_ID", "INSTAGRAM_APP_SECRET");
const graph = (path: string, params: Record<string, string>) =>
  `https://graph.instagram.com/${GRAPH_VERSION()}/${path}?${new URLSearchParams(params)}`;

/** Asked for once, when connecting, so replies and results work without connecting again. */
export const INSTAGRAM_SCOPES = [
  "instagram_business_basic",
  "instagram_business_content_publish",
  "instagram_business_manage_comments",
  "instagram_business_manage_messages",
  "instagram_business_manage_insights",
];

export const instagram: SocialProvider = {
  platform: "instagram",
  configured: () => app() !== null,

  authorizeUrl({ state, redirectUri }) {
    const { id } = need(app(), NAME);
    const query = new URLSearchParams({
      client_id: id,
      redirect_uri: redirectUri,
      response_type: "code",
      scope: INSTAGRAM_SCOPES.join(","),
      state,
    });
    return `https://www.instagram.com/oauth/authorize?${query}`;
  },

  async finishConnect({ code, redirectUri }) {
    const { id, secret } = need(app(), NAME);
    const short = await call(
      NAME,
      "https://api.instagram.com/oauth/access_token",
      form({ client_id: id, client_secret: secret, grant_type: "authorization_code", redirect_uri: redirectUri, code }),
    );
    const shortToken = field(short.body, "access_token", NAME);
    const long = await call(
      NAME,
      `https://graph.instagram.com/access_token?${new URLSearchParams({ grant_type: "ig_exchange_token", client_secret: secret, access_token: shortToken })}`,
    );
    const tokens: Tokens = {
      access: field(long.body, "access_token", NAME),
      expiresAt: expiresIn((long.body as Record<string, unknown>).expires_in),
    };
    const me = await call(NAME, graph("me", { fields: "user_id,username,name", access_token: tokens.access }));
    const username = field(me.body, "username", NAME);
    const name = (me.body as Record<string, unknown>).name;
    return {
      account: { id: field(me.body, "user_id", NAME), name: typeof name === "string" && name ? name : `@${username}`, handle: `@${username}` },
      tokens,
    };
  },

  async refresh({ tokens }) {
    if (!expiresWithin(tokens.expiresAt, 10)) return null;
    const { body } = await call(
      NAME,
      `https://graph.instagram.com/refresh_access_token?${new URLSearchParams({ grant_type: "ig_refresh_token", access_token: tokens.access })}`,
    );
    return { access: field(body, "access_token", NAME), expiresAt: expiresIn((body as Record<string, unknown>).expires_in) };
  },

  async publish({ account, tokens }: Connection, post: OutgoingPost): Promise<Published> {
    if (post.photos.length === 0) throw new PlatformError("Instagram needs at least one photo.");
    const token = tokens.access;
    const make = async (params: Record<string, string>) =>
      field((await call(NAME, graph(`${account.id}/media`, {}), form({ ...params, access_token: token }))).body, "id", NAME);
    const ready = (id: string) =>
      waitUntilReady(NAME, (c) => graph(c, { fields: "status_code", access_token: token }), id, "status_code");

    // Vendors invited as collaborators: Instagram sends each an invite, and the post shows on their profile once accepted.
    const collab: Record<string, string> = post.collaborators?.length ? { collaborators: JSON.stringify(post.collaborators.slice(0, 3)) } : {};
    let container: string;
    if (post.photos.length === 1) {
      const [photo] = post.photos;
      container = await make({ image_url: photo.url, caption: post.text, ...collab, ...(photo.alt ? { alt_text: photo.alt } : {}) });
    } else {
      const children: string[] = [];
      for (const photo of post.photos.slice(0, 10)) {
        children.push(await make({ image_url: photo.url, is_carousel_item: "true", ...(photo.alt ? { alt_text: photo.alt } : {}) }));
      }
      for (const child of children) await ready(child);
      container = await make({ media_type: "CAROUSEL", children: children.join(","), caption: post.text, ...collab });
    }
    await ready(container);
    const published = await call(NAME, graph(`${account.id}/media_publish`, {}), form({ creation_id: container, access_token: token }));
    const id = field(published.body, "id", NAME);
    const link = await call(NAME, graph(id, { fields: "permalink", access_token: token })).catch(() => null);
    const permalink = (link?.body as Record<string, unknown> | null)?.permalink;
    return { id, url: typeof permalink === "string" ? permalink : null };
  },

  async fetchIncoming({ account, tokens }: Connection, since: string): Promise<Incoming[]> {
    const token = tokens.access;
    const out: Incoming[] = [];
    const own = account.handle?.replace(/^@/, "").toLowerCase();
    // Comments on the 20 latest posts (an older post can still get new comments).
    const media = await call(NAME, graph(`${account.id}/media`, { fields: "id,caption,permalink,comments_count", limit: "20", access_token: token }));
    for (const m of ((media.body as { data?: Record<string, unknown>[] } | null)?.data ?? []).filter((m) => Number(m.comments_count) > 0)) {
      const comments = await call(NAME, graph(`${m.id}/comments`, { fields: "id,text,timestamp,username,from", limit: "50", access_token: token }));
      for (const c of (comments.body as { data?: Record<string, unknown>[] } | null)?.data ?? []) {
        const at = isoTime(c.timestamp);
        const from = (c.from ?? {}) as { id?: string; username?: string };
        const username = String(c.username ?? from.username ?? "");
        if (!after(at, since) || username.toLowerCase() === own || from.id === account.id) continue;
        out.push({
          id: String(c.id),
          kind: "comment",
          from: { id: String(from.id ?? username), name: username ? `@${username}` : "Someone", handle: username ? `@${username}` : null },
          text: String(c.text ?? ""),
          at,
          post: { id: String(m.id), text: String(m.caption ?? "").slice(0, 300), url: typeof m.permalink === "string" ? m.permalink : null },
          replyTo: { comment: String(c.id) },
        });
      }
    }
    // Direct messages: the newest message in each conversation, when it's from them. Needs Meta's approval
    // for messaging, so a refusal here doesn't stop comments from coming through.
    try {
      const convos = await call(
        NAME,
        graph(`${account.id}/conversations`, { platform: "instagram", fields: "id,messages.limit(3){id,created_time,from,message}", limit: "25", access_token: token }),
      );
      for (const convo of (convos.body as { data?: { id: string; messages?: { data?: Record<string, unknown>[] } }[] } | null)?.data ?? []) {
        const latest = convo.messages?.data?.[0];
        if (!latest) continue;
        const from = (latest.from ?? {}) as { id?: string; username?: string };
        const at = isoTime(latest.created_time);
        if (!after(at, since) || !from.id || from.id === account.id || !latest.message) continue;
        out.push({
          id: String(latest.id),
          kind: "message",
          from: { id: from.id, name: from.username ? `@${from.username}` : "Someone", handle: from.username ? `@${from.username}` : null },
          text: String(latest.message),
          at,
          replyTo: { recipient: from.id },
        });
      }
    } catch (error) {
      if (error instanceof PlatformError && error.reconnect) throw error;
    }
    return out;
  },

  async sendReply({ account, tokens }: Connection, item: Incoming, text: string): Promise<Published> {
    if (item.replyTo.comment) {
      const { body } = await call(NAME, graph(`${item.replyTo.comment}/replies`, {}), form({ message: text, access_token: tokens.access }));
      return { id: field(body, "id", NAME), url: item.post?.url ?? null };
    }
    if (!item.replyTo.recipient) throw new PlatformError("Instagram didn't say who to answer.");
    const { body } = await call(
      NAME,
      graph(`${account.id}/messages`, { access_token: tokens.access }),
      json({ recipient: { id: item.replyTo.recipient }, message: { text } }),
    ).catch((error) => {
      // Instagram allows answering a message only within 24 hours of it.
      if (error instanceof PlatformError && /24|window|outside/i.test(error.message)) {
        throw new PlatformError("Instagram only allows replies to a message within 24 hours of it. Answer it in the Instagram app instead.");
      }
      throw error;
    });
    return { id: field(body, "message_id", NAME), url: null };
  },

  async fetchResults({ tokens }: Connection, externalId: string): Promise<PostResults> {
    try {
      const { body } = await call(NAME, graph(`${externalId}/insights`, { metric: "reach,views,likes,comments,saved,shares", access_token: tokens.access }));
      const m = insightValues(body);
      return defined({ likes: m.likes, comments: m.comments, saves: m.saved, shares: m.shares, reach: m.reach, views: m.views });
    } catch (error) {
      // Insights can be refused for some posts (or before Meta approves the permission): the plain counts still come through.
      if (!(error instanceof PlatformError) || error.reconnect || error.retry) throw error;
      const { body } = await call(NAME, graph(externalId, { fields: "like_count,comments_count", access_token: tokens.access }));
      const b = (body ?? {}) as Record<string, unknown>;
      return defined({ likes: count(b.like_count), comments: count(b.comments_count) });
    }
  },

  async fetchEarlierPosts({ account, tokens }: Connection, limit: number): Promise<EarlierPost[]> {
    const { body } = await call(
      NAME,
      graph(`${account.id}/media`, { fields: "id,caption,permalink,timestamp,like_count,comments_count", limit: String(limit), access_token: tokens.access }),
    );
    return ((body as { data?: Record<string, unknown>[] } | null)?.data ?? [])
      .map((m) => earlierPost(m.id, m.caption, m.permalink, m.timestamp, m.like_count, m.comments_count))
      .filter((p): p is EarlierPost => p !== null);
  },
};
