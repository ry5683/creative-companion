import { bearer, call, credentials, expiresIn, expiresWithin, field, form, json, need } from "./http";
import { PlatformError, type Connection, type OutgoingPost, type Published, type SocialProvider, type Tokens } from "./types";

/**
 * Pinterest, through its API v5: the person signs in with a Pinterest
 * business account (free) and pins go to one of their boards (the first
 * one, or a new "My work" board when they have none). Set up in
 * docs/publishing.md. Until Pinterest grants the app Standard access, pins
 * it makes are only visible to the person who made them.
 *
 * Sign-ins last 30 days and are renewed with the refresh token, which lasts a year.
 */

const NAME = "Pinterest";
const app = () => credentials("PINTEREST_APP_ID", "PINTEREST_APP_SECRET");
const API = "https://api.pinterest.com/v5";
const basic = (id: string, secret: string) => ({ Authorization: `Basic ${Buffer.from(`${id}:${secret}`).toString("base64")}` });

export const PINTEREST_SCOPES = ["user_accounts:read", "boards:read", "boards:write", "pins:read", "pins:write"];

/** The board new pins go to when the person has none. */
export const NEW_BOARD_NAME = "My work";

function readTokens(body: unknown, previous?: Tokens): Tokens {
  const b = (body ?? {}) as Record<string, unknown>;
  return {
    access: field(body, "access_token", NAME),
    refresh: typeof b.refresh_token === "string" ? b.refresh_token : (previous?.refresh ?? null),
    expiresAt: expiresIn(b.expires_in),
  };
}

/** The board to pin to: the one picked when connecting, else the first, else a new one. */
async function boardFor(connection: Connection): Promise<string> {
  const saved = connection.account.extra?.board;
  if (saved) return saved;
  const token = connection.tokens.access;
  const boards = await call(NAME, `${API}/boards?page_size=25`, { headers: bearer(token) });
  const first = ((boards.body as { items?: { id?: string }[] } | null)?.items ?? []).find((b) => b.id)?.id;
  if (first) return first;
  const made = await call(NAME, `${API}/boards`, json({ name: NEW_BOARD_NAME, privacy: "PUBLIC" }, bearer(token)));
  return field(made.body, "id", NAME);
}

export const pinterest: SocialProvider = {
  platform: "pinterest",
  configured: () => app() !== null,

  authorizeUrl({ state, redirectUri }) {
    const { id } = need(app(), NAME);
    const query = new URLSearchParams({ client_id: id, redirect_uri: redirectUri, response_type: "code", scope: PINTEREST_SCOPES.join(","), state });
    return `https://www.pinterest.com/oauth/?${query}`;
  },

  async finishConnect({ code, redirectUri }) {
    const { id, secret } = need(app(), NAME);
    const token = await call(NAME, `${API}/oauth/token`, form({ grant_type: "authorization_code", code, redirect_uri: redirectUri }, basic(id, secret)));
    const tokens = readTokens(token.body);
    const me = await call(NAME, `${API}/user_account`, { headers: bearer(tokens.access) });
    const username = field(me.body, "username", NAME);
    const business = (me.body as Record<string, unknown>).business_name;
    const boards = await call(NAME, `${API}/boards?page_size=25`, { headers: bearer(tokens.access) });
    const first = ((boards.body as { items?: { id?: string; name?: string }[] } | null)?.items ?? []).find((b) => b.id);
    return {
      account: {
        id: username,
        name: typeof business === "string" && business ? business : `@${username}`,
        handle: `@${username}`,
        ...(first?.id ? { extra: { board: first.id, boardName: first.name ?? "" } } : {}),
      },
      tokens,
    };
  },

  async refresh({ tokens }) {
    if (!tokens.refresh || !expiresWithin(tokens.expiresAt, 5)) return null;
    const { id, secret } = need(app(), NAME);
    const { body } = await call(NAME, `${API}/oauth/token`, form({ grant_type: "refresh_token", refresh_token: tokens.refresh }, basic(id, secret)));
    return readTokens(body, tokens);
  },

  async publish(connection: Connection, post: OutgoingPost): Promise<Published> {
    const photos = post.photos.slice(0, 5);
    if (photos.length === 0) throw new PlatformError("A pin needs a photo.");
    const board = await boardFor(connection);
    const media =
      photos.length === 1
        ? { source_type: "image_url", url: photos[0].url }
        : { source_type: "multiple_image_urls", items: photos.map((p) => ({ url: p.url })), index: 0 };
    const created = await call(
      NAME,
      `${API}/pins`,
      json(
        {
          board_id: board,
          description: post.text.slice(0, 500),
          ...(post.title ? { title: post.title.slice(0, 100) } : {}),
          ...(post.link ? { link: post.link } : {}),
          ...(photos[0].alt ? { alt_text: photos[0].alt.slice(0, 500) } : {}),
          media_source: media,
        },
        bearer(connection.tokens.access),
      ),
    );
    const id = field(created.body, "id", NAME);
    return { id, url: `https://www.pinterest.com/pin/${id}/` };
  },
};
