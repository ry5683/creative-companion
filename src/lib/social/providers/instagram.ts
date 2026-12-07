import { GRAPH_VERSION, waitUntilReady } from "./meta";
import { call, credentials, expiresIn, expiresWithin, field, form, need } from "./http";
import { PlatformError, type Connection, type OutgoingPost, type Published, type SocialProvider, type Tokens } from "./types";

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

    let container: string;
    if (post.photos.length === 1) {
      const [photo] = post.photos;
      container = await make({ image_url: photo.url, caption: post.text, ...(photo.alt ? { alt_text: photo.alt } : {}) });
    } else {
      const children: string[] = [];
      for (const photo of post.photos.slice(0, 10)) {
        children.push(await make({ image_url: photo.url, is_carousel_item: "true", ...(photo.alt ? { alt_text: photo.alt } : {}) }));
      }
      for (const child of children) await ready(child);
      container = await make({ media_type: "CAROUSEL", children: children.join(","), caption: post.text });
    }
    await ready(container);
    const published = await call(NAME, graph(`${account.id}/media_publish`, {}), form({ creation_id: container, access_token: token }));
    const id = field(published.body, "id", NAME);
    const link = await call(NAME, graph(id, { fields: "permalink", access_token: token })).catch(() => null);
    const permalink = (link?.body as Record<string, unknown> | null)?.permalink;
    return { id, url: typeof permalink === "string" ? permalink : null };
  },
};
