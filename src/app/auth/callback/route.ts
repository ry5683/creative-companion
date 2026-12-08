import { connection, NextResponse, type NextRequest } from "next/server";
import { markActive, serverSupabase } from "@/lib/auth";
import { allowedHosts } from "@/lib/http";
import { callbackError, hasCodeVerifier } from "@/lib/signInOptions";
import { isHosted } from "@/lib/storage";

/**
 * Where Apple and Google sign-in come back to (started at /auth/oauth).
 *
 * Supabase sends ?code=, which is swapped here for a session using the
 * one-time secret /auth/oauth left in a cookie, and the session is set as
 * cookies, as /auth/confirm does for the email link.
 *
 * Accounts are invite-only, so Supabase is set not to create new ones
 * (docs/deployment.md, "Allow new users to sign up" off). A Google or Apple
 * account whose email matches an invited account is joined to it by
 * Supabase; any other comes back with error_code=signup_disabled, and the
 * sign-in page says so in plain words.
 */
export async function GET(request: NextRequest) {
  await connection();
  const url = request.nextUrl;
  const host = (request.headers.get("host") ?? url.host).replace(/:\d+$/, "").toLowerCase();
  if (!allowedHosts().has(host)) return new Response("Not found", { status: 404 });
  const to = (path: string) => new NextResponse(null, { status: 303, headers: { location: path } });
  if (!isHosted()) return to("/");

  const failed = callbackError(url.searchParams);
  if (failed) return to(`/sign-in?error=${failed}`);

  const code = url.searchParams.get("code");
  if (!code) return to("/sign-in?error=provider");
  // Only the window that started the sign-in holds its one-time secret.
  // On an iPhone or iPad, the installed app shows Apple's or Google's page
  // in a Safari sheet with Safari's cookies; when it comes back here, both
  // the sheet and the app may load this address. Only the app has the
  // secret, so the sheet must not use up the one-time code first.
  if (!hasCodeVerifier(request.cookies.getAll().map((c) => c.name))) return to("/sign-in?error=provider");
  try {
    const supabase = await serverSupabase();
    const { error } = await supabase.auth.exchangeCodeForSession(code);
    if (error) return to("/sign-in?error=provider");
  } catch {
    return to("/sign-in?error=provider");
  }
  // A fresh sign-in starts the idle clock afresh (see lib/idle).
  await markActive();
  return to("/");
}

