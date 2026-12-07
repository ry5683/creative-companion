import { GRAPH_VERSION } from "./meta";
import { call, credentials, field, form, need } from "./http";
import { PlatformError, type Connection, type OutgoingPost, type Published, type SocialProvider } from "./types";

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
};
