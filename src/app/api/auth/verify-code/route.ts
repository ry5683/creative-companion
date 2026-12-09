import { connection } from "next/server";
import { markActive, normalizeEmail, serverSupabase } from "@/lib/auth";
import { AppError, badRequest } from "@/lib/errors";
import { handle, readJson } from "@/lib/http";
import { CODE } from "@/lib/pluginAuth";
import { isReviewSignIn, signInForReview } from "@/lib/reviewSignIn";
import { isHosted } from "@/lib/storage";

/**
 * Signs in with the code from the sign-in email instead of its link.
 *
 * It exists for the installed app (Add to Home Screen on a phone, Install or
 * Add to Dock on a computer). The link in the email opens in the browser,
 * and on an iPhone or iPad the installed app keeps its own cookies, apart
 * from Safari's, so the session the link sets never reaches the app. Typing
 * the code in the app sets the session right there, as cookies, the same
 * way /auth/confirm does for the link.
 *
 * The code and the link are one sign-in: using either one uses up both.
 * Supabase limits how many codes can be tried.
 */
export const POST = handle(
  async (request: Request) => {
    await connection();
    if (!isHosted()) throw new AppError(404, "NOT_FOUND", "Sign-in is only used by the hosted version.");
    const body = await readJson(request);
    const email = normalizeEmail(body.email);
    const code = typeof body.code === "string" ? body.code.replace(/\s+/g, "") : "";
    if (!email || !CODE.test(code)) throw badRequest("Enter the code from the sign-in email.");
    const supabase = await serverSupabase();
    // Apple's App Review account, while it is set up (lib/reviewSignIn.ts).
    if (isReviewSignIn(email, code) && (await signInForReview(email, supabase))) {
      await markActive();
      return Response.json({ signedIn: true });
    }
    const { error } = await supabase.auth.verifyOtp({ email, token: code, type: "email" });
    if (error) {
      if (error.status === 429) throw new AppError(429, "TOO_MANY_REQUESTS", "Too many tries. Wait a few minutes, then try again.");
      throw new AppError(400, "CODE_INVALID", "That code is wrong or has expired. Check the newest email, or ask for a new one.");
    }
    // A fresh sign-in starts the idle clock afresh (see lib/idle), as the link does.
    await markActive();
    return Response.json({ signedIn: true });
  },
  { signedOut: true },
);
