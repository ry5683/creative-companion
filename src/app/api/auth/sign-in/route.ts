import { connection } from "next/server";
import { normalizeEmail, serverSupabase } from "@/lib/auth";
import { AppError, badRequest } from "@/lib/errors";
import { handle, readJson } from "@/lib/http";
import { isHosted } from "@/lib/storage";

const SENT = {
  sent: true,
  message: "If that email has an account, a sign-in link is on its way. It works once and expires in an hour.",
};

/**
 * Emails a sign-in link. Accounts are invite-only (see scripts/accounts.mjs),
 * so no account is created here, and the reply is the same whether or not
 * the address has one, so it cannot be used to find out who is a member.
 */
export const POST = handle(
  async (request: Request) => {
    await connection();
    if (!isHosted()) throw new AppError(404, "NOT_FOUND", "Sign-in is only used by the hosted version.");
    const email = normalizeEmail((await readJson(request)).email);
    if (!email) throw badRequest("Enter a valid email address.");
    const site = process.env.CC_SITE_URL ?? new URL(request.url).origin;
    const supabase = await serverSupabase();
    const { error } = await supabase.auth.signInWithOtp({
      email,
      options: { shouldCreateUser: false, emailRedirectTo: `${site}/auth/confirm` },
    });
    if (error) {
      if (error.status === 429) {
        throw new AppError(429, "TOO_MANY_REQUESTS", "Too many sign-in emails. Wait a few minutes, then try again.");
      }
      // An address without an account is refused by Supabase; answer as if
      // it worked. Anything else is logged by code only, without the address.
      if (!/signups? not allowed|not found|user not/i.test(error.message)) {
        console.error(`Sign-in email failed: ${error.status ?? ""} ${error.code ?? ""}`);
        throw new AppError(503, "SIGN_IN_UNAVAILABLE", "The sign-in email could not be sent. Please try again later.");
      }
    }
    return Response.json(SENT);
  },
  { signedOut: true },
);
