import { NextResponse, type NextRequest } from "next/server";
import { LANDING_PATH, hasSessionCookie } from "./lib/publicPages";

/**
 * One address for everyone. Hosted:
 *
 * - someone with no session who opens the site's address ("/") sees the
 *   public landing page (it has "Sign in" and "Get early access");
 * - someone signed in goes straight to the app, and is sent there from the
 *   landing page too.
 *
 * Every local run (no accounts) gets the app at "/", and the landing page
 * stays reachable at /welcome to work on it.
 *
 * Only the cookie's presence is checked here: it's fast and needs no
 * network. An expired session still reaches the app, which sends it to
 * sign in as it always has.
 */
export function proxy(request: NextRequest) {
  if (process.env.CC_STORAGE !== "supabase") return NextResponse.next();
  const names = request.cookies.getAll().map((cookie) => cookie.name);
  const signedIn = hasSessionCookie(names);
  const onLanding = request.nextUrl.pathname === LANDING_PATH;
  if (signedIn === onLanding) {
    const url = request.nextUrl.clone();
    url.pathname = signedIn ? "/" : LANDING_PATH;
    return NextResponse.redirect(url);
  }
  return NextResponse.next();
}

// Written out: the matcher has to be a literal Next can read at build time.
export const config = { matcher: ["/", "/welcome"] };
