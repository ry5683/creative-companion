import { connection, NextResponse, type NextRequest } from "next/server";
import { serverSupabase } from "@/lib/auth";
import { allowedHosts } from "@/lib/http";
import { enabledProvider } from "@/lib/signInOptions";
import { isHosted } from "@/lib/storage";

/**
 * Starts "Sign in with Apple" or "Sign in with Google":
 * /auth/oauth?provider=apple
 *
 * The sign-in page links here as a plain page visit (not a fetch), so the
 * whole trip to Apple or Google and back happens in the same window. That
 * matters for the installed app on an iPhone or iPad: it keeps its own
 * cookies apart from Safari's, and a page visit keeps the trip inside the
 * app, so the session lands in the app's own cookies.
 *
 * Supabase does the talking to Apple and Google. Here it gives the address
 * of their sign-in page, and keeps a one-time secret (the PKCE code
 * verifier) in a cookie, which /auth/callback needs to finish. Only one
 * fixed return address is used, so it matches the Redirect URLs list in
 * Supabase exactly.
 */
export async function GET(request: NextRequest) {
  await connection();
  const host = (request.headers.get("host") ?? request.nextUrl.host).replace(/:\d+$/, "").toLowerCase();
  if (!allowedHosts().has(host)) return new Response("Not found", { status: 404 });
  const back = (error: string) => new NextResponse(null, { status: 303, headers: { location: `/sign-in?error=${error}` } });
  if (!isHosted()) return back("provider");

  const provider = enabledProvider(request.nextUrl.searchParams.get("provider"));
  if (!provider) return back("provider");

  const site = process.env.CC_SITE_URL ?? request.nextUrl.origin;
  try {
    const supabase = await serverSupabase();
    const { data, error } = await supabase.auth.signInWithOAuth({
      provider,
      options: {
        redirectTo: `${site}/auth/callback`,
        // We send the person there ourselves (below), from the server.
        skipBrowserRedirect: true,
        // Google: let people with more than one Google account pick which.
        ...(provider === "google" ? { queryParams: { prompt: "select_account" } } : {}),
      },
    });
    if (error || !data.url) {
      console.error(`Sign in with ${provider} could not start: ${error?.status ?? ""} ${error?.code ?? ""}`);
      return back("provider");
    }
    return new NextResponse(null, { status: 303, headers: { location: data.url } });
  } catch {
    // Sign-in not configured (no Supabase settings): already logged by lib/auth.
    return back("provider");
  }
}
