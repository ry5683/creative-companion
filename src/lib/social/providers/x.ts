import type { Incoming } from "../inbox";
import type { PostResults } from "../results";
import { after, bearer, call, count, credentials, defined, expiresIn, field, form, isoTime, json, need, photoBytes } from "./http";
import { PlatformError, type Connection, type OutgoingPost, type Published, type SocialProvider, type Tokens } from "./types";

/**
 * X, through its OAuth 2.0 sign-in with PKCE. Sign-ins last two hours and
 * come with a renewal token, used (and replaced) whenever one is close to
 * expiring. Posting works on X's free API tier; reading replies and
 * results needs a paid tier. Set up in docs/publishing.md.
 */

const NAME = "X";
const app = () => credentials("X_CLIENT_ID", "X_CLIENT_SECRET");
const basic = () => {
  const { id, secret } = need(app(), NAME);
  return { Authorization: `Basic ${Buffer.from(`${encodeURIComponent(id)}:${encodeURIComponent(secret)}`).toString("base64")}` };
};

export const X_SCOPES = ["tweet.read", "tweet.write", "users.read", "media.write", "offline.access"];

function readTokens(body: unknown, previous?: Tokens): Tokens {
  const b = body as Record<string, unknown>;
  return {
    access: field(body, "access_token", NAME),
    refresh: typeof b.refresh_token === "string" ? b.refresh_token : (previous?.refresh ?? null),
    expiresAt: expiresIn(b.expires_in),
  };
}

export const x: SocialProvider = {
  platform: "x",
  configured: () => app() !== null,

  authorizeUrl({ state, redirectUri, challenge }) {
    const { id } = need(app(), NAME);
    const query = new URLSearchParams({
      response_type: "code",
      client_id: id,
      redirect_uri: redirectUri,
      scope: X_SCOPES.join(" "),
      state,
      code_challenge: challenge,
      code_challenge_method: "S256",
    });
    return `https://x.com/i/oauth2/authorize?${query}`;
  },

  async finishConnect({ code, redirectUri, verifier }) {
    const { body } = await call(
      NAME,
      "https://api.x.com/2/oauth2/token",
      form({ grant_type: "authorization_code", code, redirect_uri: redirectUri, code_verifier: verifier }, basic()),
    );
    const tokens = readTokens(body);
    const me = await call(NAME, "https://api.x.com/2/users/me", { headers: bearer(tokens.access) });
    const data = (me.body as { data?: { id?: string; name?: string; username?: string } } | null)?.data;
    if (!data?.id || !data.username) throw new PlatformError("X sent back something unexpected. Please try connecting again.");
    return { account: { id: data.id, name: data.name || `@${data.username}`, handle: `@${data.username}` }, tokens };
  },

  async refresh({ tokens }) {
    if (!tokens.refresh) return null;
    if (tokens.expiresAt && Date.parse(tokens.expiresAt) - Date.now() > 10 * 60_000) return null;
    const { body } = await call(NAME, "https://api.x.com/2/oauth2/token", form({ grant_type: "refresh_token", refresh_token: tokens.refresh }, basic()));
    return readTokens(body, tokens);
  },

  async publish({ account, tokens }: Connection, post: OutgoingPost): Promise<Published> {
    const mediaIds: string[] = [];
    for (const photo of post.photos.slice(0, 4)) {
      const { bytes, type } = await photoBytes(NAME, photo.url);
      const upload = new FormData();
      upload.append("media", new Blob([Buffer.from(bytes)], { type }), "photo.jpg");
      upload.append("media_category", "tweet_image");
      const { body } = await call(NAME, "https://api.x.com/2/media/upload", { method: "POST", headers: bearer(tokens.access), body: upload });
      const id = (body as { data?: { id?: string } } | null)?.data?.id;
      if (!id) throw new PlatformError("X didn't take a photo. It will be tried again.", { retry: true });
      if (photo.alt) {
        await call(NAME, "https://api.x.com/2/media/metadata", json({ id, metadata: { alt_text: { text: photo.alt.slice(0, 1000) } } }, bearer(tokens.access))).catch(
          () => undefined,
        );
      }
      mediaIds.push(id);
    }
    const { body } = await call(
      NAME,
      "https://api.x.com/2/tweets",
      json({ text: post.text, ...(mediaIds.length ? { media: { media_ids: mediaIds } } : {}) }, bearer(tokens.access)),
    );
    const id = (body as { data?: { id?: string } } | null)?.data?.id;
    if (!id) throw new PlatformError("X didn't confirm the post. Check X before trying again.");
    const handle = account.handle?.replace(/^@/, "");
    return { id, url: handle ? `https://x.com/${handle}/status/${id}` : null };
  },

  async fetchIncoming({ account, tokens }: Connection, since: string): Promise<Incoming[]> {
    const query = new URLSearchParams({
      start_time: new Date(Math.max(Date.parse(since), Date.now() - 7 * 86_400_000)).toISOString(),
      max_results: "50",
      "tweet.fields": "created_at,conversation_id",
      expansions: "author_id",
      "user.fields": "username,name",
    });
    let body: unknown;
    try {
      ({ body } = await call(NAME, `https://api.x.com/2/users/${account.id}/mentions?${query}`, { headers: bearer(tokens.access) }));
    } catch (error) {
      if (error instanceof PlatformError && !error.reconnect && !error.retry) {
        throw new PlatformError("X's API plan for this app doesn't include reading replies yet.");
      }
      throw error;
    }
    const b = body as { data?: Record<string, unknown>[]; includes?: { users?: { id: string; username: string; name: string }[] } } | null;
    const users = new Map((b?.includes?.users ?? []).map((u) => [u.id, u]));
    const out: Incoming[] = [];
    for (const t of b?.data ?? []) {
      const at = isoTime(t.created_at);
      const user = users.get(String(t.author_id));
      if (!after(at, since) || t.author_id === account.id) continue;
      out.push({
        id: String(t.id),
        kind: "comment",
        from: { id: String(t.author_id), name: user?.name || "Someone", handle: user ? `@${user.username}` : null },
        text: String(t.text ?? ""),
        at,
        replyTo: { tweet: String(t.id) },
      });
    }
    return out;
  },

  async sendReply({ account, tokens }: Connection, item: Incoming, text: string): Promise<Published> {
    const { body } = await call(NAME, "https://api.x.com/2/tweets", json({ text, reply: { in_reply_to_tweet_id: item.replyTo.tweet ?? item.id } }, bearer(tokens.access)));
    const id = (body as { data?: { id?: string } } | null)?.data?.id;
    if (!id) throw new PlatformError("X didn't confirm the reply. Check X before trying again.");
    const handle = account.handle?.replace(/^@/, "");
    return { id, url: handle ? `https://x.com/${handle}/status/${id}` : null };
  },

  async fetchResults({ tokens }: Connection, externalId: string): Promise<PostResults> {
    const { body } = await call(NAME, `https://api.x.com/2/tweets/${encodeURIComponent(externalId)}?tweet.fields=public_metrics`, { headers: bearer(tokens.access) });
    const m = ((body as { data?: { public_metrics?: Record<string, unknown> } } | null)?.data?.public_metrics ?? {}) as Record<string, unknown>;
    const reposts = count(m.retweet_count);
    const quotes = count(m.quote_count);
    return defined({
      likes: count(m.like_count),
      comments: count(m.reply_count),
      shares: reposts === undefined && quotes === undefined ? undefined : (reposts ?? 0) + (quotes ?? 0),
      saves: count(m.bookmark_count),
      views: count(m.impression_count),
    });
  },
};
