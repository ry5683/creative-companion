import { cookies } from "next/headers";
import { createServerClient } from "@supabase/ssr";
import { createClient, type SupabaseClient, type User } from "@supabase/supabase-js";
import { AppError } from "./errors";
import { ACTIVITY_COOKIE, BACKGROUND_HEADER, REFRESH_MS, isIdle, parseActiveAt } from "./idle";
import { SupabaseStorage } from "./supabaseStorage";

/**
 * Sign-in for the hosted version (CC_STORAGE=supabase). Server only: it
 * reads the session from the request's cookies. The browser never sees a
 * Supabase key other than through those cookies, and the secret key is not
 * used here at all.
 *
 * Every API route goes through handle() in ./http, which calls
 * signedInStorage() before the route runs, so a route cannot forget to
 * check.
 */

export const signInRequired = () => new AppError(401, "SIGN_IN_REQUIRED", "Please sign in to continue.");
export const signedOutIdle = () =>
  new AppError(401, "SIGNED_OUT_IDLE", "You were signed out after 2 hours without activity. Sign in again to carry on.");

function config(): { url: string; key: string } {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
  if (!url || !key) {
    // Fail closed, and say nothing about which setting is missing.
    console.error("Sign-in is not configured: NEXT_PUBLIC_SUPABASE_URL or NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY is missing.");
    throw new AppError(503, "SIGN_IN_UNAVAILABLE", "Sign-in is not available right now. Please try again later.");
  }
  return { url, key };
}

export const SESSION_COOKIE = {
  httpOnly: true,
  secure: process.env.NODE_ENV === "production",
  sameSite: "lax",
  path: "/",
} as const;

/** A Supabase client acting as whoever this request's cookies say. Refreshed tokens are written back as cookies. */
export async function serverSupabase(): Promise<SupabaseClient> {
  const { url, key } = config();
  const store = await cookies();
  return createServerClient(url, key, {
    cookies: {
      getAll: () => store.getAll(),
      setAll: (list) => {
        // Page scripts never need the session, so it is kept out of their reach
        // (httpOnly), sent only over HTTPS when hosted, and not sent along with
        // requests other websites start (sameSite).
        for (const { name, value, options } of list) {
          store.set(name, value, { ...options, ...SESSION_COOKIE });
        }
      },
    },
  });
}

/**
 * The signed-in user, checked with Supabase on every call (getUser() asks
 * the auth server, so a signed-out or deleted account is refused even if
 * its cookie has not expired), or null.
 */
export async function currentUser(supabase?: SupabaseClient): Promise<User | null> {
  const client = supabase ?? (await serverSupabase());
  const { data, error } = await client.auth.getUser();
  if (error || !data.user) return null;
  return data.user;
}

/**
 * A Supabase client with no cookies and no saved session: for the Lightroom
 * plugin's sign-in, and for requests that carry their own access token.
 */
export function plainSupabase(accessToken?: string): SupabaseClient {
  const { url, key } = config();
  return createClient(url, key, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
    ...(accessToken ? { global: { headers: { Authorization: `Bearer ${accessToken}` } } } : {}),
  });
}

/** The access token a non-browser client (the Lightroom plugin) sends instead of a cookie. */
export function bearerToken(request?: Request): string | null {
  const header = request?.headers.get("authorization") ?? "";
  const match = /^Bearer\s+([A-Za-z0-9._-]{20,4096})$/.exec(header.trim());
  return match ? match[1] : null;
}

/** Kept as long as the session cookies (400 days), so it is never missing while they are there. */
const ACTIVITY_MAX_AGE = 400 * 24 * 60 * 60;

/** Starts the idle clock afresh: on sign-in. */
export async function markActive(now = Date.now()): Promise<void> {
  (await cookies()).set(ACTIVITY_COOKIE, String(now), { ...SESSION_COOKIE, maxAge: ACTIVITY_MAX_AGE });
}

export async function clearActivity(): Promise<void> {
  (await cookies()).delete({ name: ACTIVITY_COOKIE, path: "/" });
}

/**
 * Signs a browser session out when it has gone too long without activity
 * (see ./idle), and otherwise notes this request as activity, unless the
 * page sent it on its own in the background. A session from before this
 * check existed has no activity time yet and starts its clock now.
 */
export async function checkActivity(supabase: SupabaseClient, request?: Request, now = Date.now()): Promise<void> {
  const last = parseActiveAt((await cookies()).get(ACTIVITY_COOKIE)?.value);
  if (isIdle(last, now)) {
    await supabase.auth.signOut({ scope: "local" }).catch(() => undefined);
    await clearActivity();
    throw signedOutIdle();
  }
  const background = request?.headers.get(BACKGROUND_HEADER) === "1";
  if (last === null || (!background && now - last >= REFRESH_MS)) await markActive(now);
}

/**
 * The storage of the signed-in user making this request. Refuses with 401
 * when nobody is signed in. The Lightroom plugin signs in with its own
 * access token (Authorization: Bearer); it is checked with Supabase like a
 * cookie, and database access still runs as that user, under row-level
 * security.
 */
export async function signedInStorage(request?: Request): Promise<SupabaseStorage> {
  const token = bearerToken(request);
  if (token) {
    const supabase = plainSupabase(token);
    const { data, error } = await supabase.auth.getUser(token);
    if (error || !data.user) throw signInRequired();
    return new SupabaseStorage(supabase, data.user.id);
  }
  const supabase = await serverSupabase();
  const user = await currentUser(supabase);
  if (!user) throw signInRequired();
  // Only browser sessions time out: the Lightroom plugin and Resolve script
  // keep their own sign-in, held in the Mac's keychain.
  await checkActivity(supabase, request);
  return new SupabaseStorage(supabase, user.id);
}

/**
 * Only same-site paths, so a sign-in link cannot send someone to another
 * website. Browsers drop tabs and line breaks from an address before
 * reading it, so "/<tab>/evil.example" would become "//evil.example" (a
 * link to another site): any control character or space is refused too.
 */
export function safeNextPath(next: string | null): string {
  if (!next || !next.startsWith("/") || next.startsWith("//") || next.includes("\\") || /[\u0000-\u0020\u007f]/.test(next)) return "/";
  return next;
}

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function normalizeEmail(input: unknown): string | null {
  if (typeof input !== "string") return null;
  const email = input.trim().toLowerCase();
  return email.length <= 254 && EMAIL.test(email) ? email : null;
}
