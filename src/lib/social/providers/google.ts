import { GOOGLE_BUTTONS, type GoogleButton } from "../../platforms";
import { bearer, call, credentials, expiresIn, expiresWithin, field, form, json, need } from "./http";
import { PlatformError, type Connection, type OutgoingPost, type Published, type SocialProvider, type Tokens } from "./types";

/**
 * Google Business Profile: updates ("posts") on the business's profile,
 * shown on Google Search and Maps, through the Business Profile APIs. The
 * person signs in with the Google account that manages the profile; the
 * first business location it manages is used. Google must approve the app
 * for these APIs first (docs/publishing.md); until then every call is refused.
 *
 * Google's sign-ins last an hour and are renewed with the refresh token.
 */

const NAME = "Google Business Profile";
const app = () => credentials("GOOGLE_BUSINESS_CLIENT_ID", "GOOGLE_BUSINESS_CLIENT_SECRET");

export const GOOGLE_BUSINESS_SCOPES = ["https://www.googleapis.com/auth/business.manage"];

function readTokens(body: unknown, previous?: Tokens): Tokens {
  const b = (body ?? {}) as Record<string, unknown>;
  return {
    access: field(body, "access_token", NAME),
    refresh: typeof b.refresh_token === "string" ? b.refresh_token : (previous?.refresh ?? null),
    expiresAt: expiresIn(b.expires_in),
  };
}

const isButton = (value: unknown): value is GoogleButton => typeof value === "string" && (GOOGLE_BUTTONS as readonly string[]).includes(value);

export const google: SocialProvider = {
  platform: "google",
  configured: () => app() !== null,

  authorizeUrl({ state, redirectUri, challenge }) {
    const { id } = need(app(), NAME);
    const query = new URLSearchParams({
      client_id: id,
      redirect_uri: redirectUri,
      response_type: "code",
      scope: GOOGLE_BUSINESS_SCOPES.join(" "),
      access_type: "offline",
      prompt: "consent",
      include_granted_scopes: "true",
      state,
      code_challenge: challenge,
      code_challenge_method: "S256",
    });
    return `https://accounts.google.com/o/oauth2/v2/auth?${query}`;
  },

  async finishConnect({ code, redirectUri, verifier }) {
    const { id, secret } = need(app(), NAME);
    const token = await call(
      NAME,
      "https://oauth2.googleapis.com/token",
      form({ grant_type: "authorization_code", code, redirect_uri: redirectUri, client_id: id, client_secret: secret, code_verifier: verifier }),
    );
    const tokens = readTokens(token.body);
    const accounts = await call(NAME, "https://mybusinessaccountmanagement.googleapis.com/v1/accounts", { headers: bearer(tokens.access) });
    const account = ((accounts.body as { accounts?: { name?: string }[] } | null)?.accounts ?? []).find((a) => a.name)?.name;
    if (!account) throw new PlatformError("That Google account doesn't manage a Business Profile.");
    const places = await call(
      NAME,
      `https://mybusinessbusinessinformation.googleapis.com/v1/${account}/locations?${new URLSearchParams({ readMask: "name,title", pageSize: "100" })}`,
      { headers: bearer(tokens.access) },
    );
    const place = ((places.body as { locations?: { name?: string; title?: string }[] } | null)?.locations ?? []).find((l) => l.name);
    if (!place?.name) throw new PlatformError("That Business Profile has no location to post to yet.");
    return {
      account: { id: place.name, name: place.title || "Your business", handle: null, extra: { account } },
      tokens,
    };
  },

  async refresh({ tokens }) {
    if (!tokens.refresh || !expiresWithin(tokens.expiresAt, 10 / 1440)) return null;
    const { id, secret } = need(app(), NAME);
    const { body } = await call(
      NAME,
      "https://oauth2.googleapis.com/token",
      form({ grant_type: "refresh_token", refresh_token: tokens.refresh, client_id: id, client_secret: secret }),
    );
    return readTokens(body, tokens);
  },

  async publish({ account, tokens }: Connection, post: OutgoingPost): Promise<Published> {
    const owner = account.extra?.account;
    if (!owner) throw new PlatformError("Connect your Business Profile again in Settings.", { reconnect: true });
    const photo = post.photos[0];
    const button = isButton(post.button) ? post.button : null;
    const created = await call(
      NAME,
      `https://mybusiness.googleapis.com/v4/${owner}/${account.id}/localPosts`,
      json(
        {
          languageCode: "en-US",
          topicType: "STANDARD",
          summary: post.text.slice(0, 1500),
          ...(photo ? { media: [{ mediaFormat: "PHOTO", sourceUrl: photo.url }] } : {}),
          ...(button && (button === "CALL" || post.link) ? { callToAction: { actionType: button, ...(button === "CALL" ? {} : { url: post.link }) } } : {}),
        },
        bearer(tokens.access),
      ),
    );
    const b = (created.body ?? {}) as Record<string, unknown>;
    return { id: field(created.body, "name", NAME), url: typeof b.searchUrl === "string" ? b.searchUrl : null };
  },
};
