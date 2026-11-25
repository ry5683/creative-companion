import { cookies } from "next/headers";
import { createServerClient } from "@supabase/ssr";
import { createClient, type SupabaseClient, type User } from "@supabase/supabase-js";
import { AppError } from "./errors";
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

/** A Supabase client acting as whoever this request's cookies say. Refreshed tokens are written back as cookies. */
export async function serverSupabase(): Promise<SupabaseClient> {
  const { url, key } = config();
  const store = await cookies();
  return createServerClient(url, key, {
    cookies: {
      getAll: () => store.getAll(),
      setAll: (list) => {
        for (const { name, value, options } of list) store.set(name, value, options);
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
  return new SupabaseStorage(supabase, user.id);
}

/** Only same-site paths, so a sign-in link cannot send someone to another website. */
export function safeNextPath(next: string | null): string {
  if (!next || !next.startsWith("/") || next.startsWith("//") || next.includes("\\")) return "/";
  return next;
}

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function normalizeEmail(input: unknown): string | null {
  if (typeof input !== "string") return null;
  const email = input.trim().toLowerCase();
  return email.length <= 254 && EMAIL.test(email) ? email : null;
}
