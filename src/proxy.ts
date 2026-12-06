import { NextResponse, type NextRequest } from "next/server";
import { LANDING_PATH, hasSessionCookie } from "./lib/publicPages";

/**
 * Hosted, someone with no session who opens the site's address sees the
 * public landing page instead of being sent to sign in. Signed-in people
 * (and every local run, which has no accounts) get the app as before.
 *
 * Only the cookie's presence is checked here: it's fast and needs no
 * network. An expired session still reaches the app, which sends it to
 * sign in as it always has.
 */
export function proxy(request: NextRequest) {
  if (process.env.CC_STORAGE !== "supabase") return NextResponse.next();
  const names = request.cookies.getAll().map((cookie) => cookie.name);
  if (hasSessionCookie(names)) return NextResponse.next();
  const url = request.nextUrl.clone();
  url.pathname = LANDING_PATH;
  return NextResponse.redirect(url);
}

export const config = { matcher: "/" };
