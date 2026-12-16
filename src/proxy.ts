import { NextResponse, type NextRequest } from "next/server";
import { NATIVE_APP_AGENT } from "./lib/nativeApp";
import { NEW_LOOK_COOKIE, newLookFor } from "./lib/newHome";
import { LANDING_PATH, hasSessionCookie } from "./lib/publicPages";

/**
 * One address for everyone. Hosted:
 *
 * - someone with no session who opens the site's address ("/") sees the
 *   public landing page (it has "Sign in" and "Get early access");
 * - someone signed in goes straight to the app, and is sent there from the
 *   landing page too.
 *
 * - the iPhone app (docs/ios-app.md) opens on sign-in instead of the
 *   landing page: someone who has the app already knows what it is, and
 *   "See how Creative Companion works" under the form still shows it.
 *
 * Every local run (no accounts) gets the app at "/", and the landing page
 * stays reachable at /welcome to work on it.
 *
 * A browser that opened /new-look sees the new Home at "/" (a rewrite to
 * /new-home), signed-in or local; nobody else's "/" changes.
 *
 * Only the cookie's presence is checked here: it's fast and needs no
 * network. An expired session still reaches the app, which sends it to
 * sign in as it always has.
 */
export function proxy(request: NextRequest) {
  if (process.env.CC_STORAGE !== "supabase") return appHome(request);
  const names = request.cookies.getAll().map((cookie) => cookie.name);
  const signedIn = hasSessionCookie(names);
  const onLanding = request.nextUrl.pathname === LANDING_PATH;
  if (!signedIn && !onLanding && request.headers.get("user-agent")?.includes(NATIVE_APP_AGENT)) {
    const url = request.nextUrl.clone();
    url.pathname = "/sign-in";
    return NextResponse.redirect(url);
  }
  if (signedIn === onLanding) {
    const url = request.nextUrl.clone();
    url.pathname = signedIn ? "/" : LANDING_PATH;
    return NextResponse.redirect(url);
  }
  return appHome(request);
}

/** "/" as the app: the new Home for a browser that opened /new-look, else as it is. */
function appHome(request: NextRequest) {
  if (request.nextUrl.pathname !== "/" || !newLookFor(request.cookies.get(NEW_LOOK_COOKIE)?.value)) return NextResponse.next();
  const url = request.nextUrl.clone();
  url.pathname = "/new-home";
  return NextResponse.rewrite(url);
}

// Written out: the matcher has to be a literal Next can read at build time.
export const config = { matcher: ["/", "/welcome"] };
