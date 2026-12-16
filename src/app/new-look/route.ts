import { NextResponse, type NextRequest } from "next/server";
import { NEW_LOOK_COOKIE } from "@/lib/newHome";

/**
 * A private switch for the new pages on the live site: /new-look turns them
 * on in this browser only, /new-look?off turns them back off. Nobody else
 * sees a change until the build-wide switch (NEXT_PUBLIC_CC_NEW_HOME=on) is set.
 */
export function GET(request: NextRequest) {
  const off = request.nextUrl.searchParams.has("off");
  const home = request.nextUrl.clone();
  home.pathname = "/";
  home.search = "";
  const response = NextResponse.redirect(home);
  if (off) response.cookies.delete(NEW_LOOK_COOKIE);
  else response.cookies.set(NEW_LOOK_COOKIE, "on", { path: "/", maxAge: 60 * 60 * 24 * 365, sameSite: "lax", httpOnly: true, secure: request.nextUrl.protocol === "https:" });
  return response;
}
