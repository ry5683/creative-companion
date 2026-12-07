import { bearer, call, credentials, expiresIn, field, form, json, need, photoBytes } from "./http";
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
};
