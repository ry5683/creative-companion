import { bearer, call, credentials, expiresIn, field, form, json, need, photoBytes } from "./http";
import { PlatformError, type Connection, type OutgoingPost, type Published, type SocialProvider } from "./types";

/**
 * LinkedIn, posting as the person (not a company page), through "Share on
 * LinkedIn" and "Sign In with LinkedIn using OpenID Connect", the two
 * products any app can add. Sign-ins last 60 days; LinkedIn gives apps a
 * way to renew them only after a partner review, so after that the person
 * is asked to connect again. Set up in docs/publishing.md.
 */

const NAME = "LinkedIn";
const app = () => credentials("LINKEDIN_CLIENT_ID", "LINKEDIN_CLIENT_SECRET");
/** LinkedIn's API version (YYYYMM); each lasts at least a year. Override with LINKEDIN_VERSION. */
const VERSION = () => process.env.LINKEDIN_VERSION?.trim() || "202605";
const rest = (token: string) => ({ ...bearer(token), "LinkedIn-Version": VERSION(), "X-Restli-Protocol-Version": "2.0.0" });

export const LINKEDIN_SCOPES = ["openid", "profile", "w_member_social"];

/**
 * LinkedIn reads post text as "little text", where some characters are
 * markup. Each is escaped so the words show as written, and hashtags are
 * turned into LinkedIn's own hashtag markup so they still link.
 */
export function littleText(text: string): string {
  const escape = (s: string) => s.replace(/[\\|{}@[\]()<>#*_~]/g, (c) => `\\${c}`);
  const out: string[] = [];
  let last = 0;
  for (const match of text.matchAll(/(^|[^\p{L}\p{N}_])#([\p{L}\p{N}_]+)/gu)) {
    const start = (match.index ?? 0) + match[1].length;
    out.push(escape(text.slice(last, start)), `{hashtag|\\#|${match[2]}}`);
    last = start + 1 + match[2].length;
  }
  out.push(escape(text.slice(last)));
  return out.join("");
}

export const linkedin: SocialProvider = {
  platform: "linkedin",
  configured: () => app() !== null,

  authorizeUrl({ state, redirectUri }) {
    const { id } = need(app(), NAME);
    const query = new URLSearchParams({ response_type: "code", client_id: id, redirect_uri: redirectUri, state, scope: LINKEDIN_SCOPES.join(" ") });
    return `https://www.linkedin.com/oauth/v2/authorization?${query}`;
  },

  async finishConnect({ code, redirectUri }) {
    const { id, secret } = need(app(), NAME);
    const { body } = await call(
      NAME,
      "https://www.linkedin.com/oauth/v2/accessToken",
      form({ grant_type: "authorization_code", code, redirect_uri: redirectUri, client_id: id, client_secret: secret }),
    );
    const b = body as Record<string, unknown>;
    const access = field(body, "access_token", NAME);
    const me = await call(NAME, "https://api.linkedin.com/v2/userinfo", { headers: bearer(access) });
    const name = (me.body as Record<string, unknown>).name;
    return {
      account: { id: field(me.body, "sub", NAME), name: typeof name === "string" && name ? name : "LinkedIn", handle: null },
      tokens: { access, refresh: typeof b.refresh_token === "string" ? b.refresh_token : null, expiresAt: expiresIn(b.expires_in) },
    };
  },

  async refresh({ tokens }) {
    // Only apps LinkedIn has approved get renewable sign-ins.
    if (!tokens.refresh || !tokens.expiresAt || Date.parse(tokens.expiresAt) - Date.now() > 7 * 86_400_000) return null;
    const { id, secret } = need(app(), NAME);
    const { body } = await call(
      NAME,
      "https://www.linkedin.com/oauth/v2/accessToken",
      form({ grant_type: "refresh_token", refresh_token: tokens.refresh, client_id: id, client_secret: secret }),
    );
    const b = body as Record<string, unknown>;
    return { access: field(body, "access_token", NAME), refresh: typeof b.refresh_token === "string" ? b.refresh_token : tokens.refresh, expiresAt: expiresIn(b.expires_in) };
  },

  async publish({ account, tokens }: Connection, post: OutgoingPost): Promise<Published> {
    const author = `urn:li:person:${account.id}`;
    const images: { id: string; altText?: string }[] = [];
    for (const photo of post.photos.slice(0, 9)) {
      const init = await call(NAME, "https://api.linkedin.com/rest/images?action=initializeUpload", json({ initializeUploadRequest: { owner: author } }, rest(tokens.access)));
      const value = (init.body as { value?: { uploadUrl?: string; image?: string } } | null)?.value;
      if (!value?.uploadUrl || !value.image) throw new PlatformError("LinkedIn didn't take the photo. It will be tried again.", { retry: true });
      const { bytes, type } = await photoBytes(NAME, photo.url);
      await call(NAME, value.uploadUrl, { method: "PUT", headers: { ...bearer(tokens.access), "Content-Type": type }, body: Buffer.from(bytes) });
      images.push({ id: value.image, ...(photo.alt ? { altText: photo.alt.slice(0, 4000) } : {}) });
    }
    const content = images.length === 1 ? { media: images[0] } : images.length > 1 ? { multiImage: { images } } : undefined;
    const created = await call(
      NAME,
      "https://api.linkedin.com/rest/posts",
      json(
        {
          author,
          commentary: littleText(post.text),
          visibility: "PUBLIC",
          distribution: { feedDistribution: "MAIN_FEED", targetEntities: [], thirdPartyDistributionChannels: [] },
          lifecycleState: "PUBLISHED",
          isReshareDisabledByAuthor: false,
          ...(content ? { content } : {}),
        },
        rest(tokens.access),
      ),
    );
    const id = created.headers.get("x-restli-id") ?? "";
    if (!id) throw new PlatformError("LinkedIn didn't confirm the post. Check LinkedIn before trying again.");
    return { id, url: `https://www.linkedin.com/feed/update/${id}/` };
  },
};
