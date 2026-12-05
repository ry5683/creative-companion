import { connection, NextResponse, type NextRequest } from "next/server";
import type { EmailOtpType } from "@supabase/supabase-js";
import { markActive, safeNextPath, serverSupabase } from "@/lib/auth";
import { allowedHosts } from "@/lib/http";
import { isHosted } from "@/lib/storage";

// Every type the email templates link with (lib/email-design): a reset
// password link signs in (there are no passwords), and email_change confirms
// a new address.
const OTP_TYPES: EmailOtpType[] = ["email", "magiclink", "invite", "signup", "recovery", "email_change"];

/**
 * Where a sign-in link from the email lands. It accepts both link styles
 * Supabase can send: ?code= (its default email template, which must be
 * opened in the browser that asked for the link) and ?token_hash=&type=
 * (the recommended template, which works in any browser). Either way the
 * session is set as cookies here, on the server, and the person is sent on
 * within this site only.
 *
 * It is a plain page visit from an email client, so the cross-site check in
 * handle() does not apply; the host name is still checked.
 */
export async function GET(request: NextRequest) {
  await connection();
  const url = request.nextUrl;
  // A relative redirect stays on the exact host the person used (Next.js may
  // report "localhost" for 127.0.0.1), so the session cookie set here is
  // sent with the next page.
  const to = (path: string) => new NextResponse(null, { status: 303, headers: { location: path } });
  const host = (request.headers.get("host") ?? url.host).replace(/:\d+$/, "").toLowerCase();
  if (!allowedHosts().has(host)) return new Response("Not found", { status: 404 });
  if (!isHosted()) return to("/");

  const supabase = await serverSupabase();
  const code = url.searchParams.get("code");
  const tokenHash = url.searchParams.get("token_hash");
  const type = OTP_TYPES.find((t) => t === url.searchParams.get("type"));

  let ok = false;
  if (code) {
    ok = !(await supabase.auth.exchangeCodeForSession(code)).error;
  } else if (tokenHash && type) {
    ok = !(await supabase.auth.verifyOtp({ token_hash: tokenHash, type })).error;
  }
  // A fresh sign-in starts the idle clock afresh (see lib/idle).
  if (ok) await markActive();
  return to(ok ? safeNextPath(url.searchParams.get("next")) : "/sign-in?error=link");
}
