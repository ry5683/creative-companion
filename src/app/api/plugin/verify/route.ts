import { connection } from "next/server";
import { normalizeEmail, plainSupabase } from "@/lib/auth";
import { AppError, badRequest } from "@/lib/errors";
import { handle, readJson } from "@/lib/http";
import { CODE, toLogin } from "@/lib/pluginAuth";
import { isHosted } from "@/lib/storage";

/**
 * The Lightroom plugin's sign-in: the email address and the code from the
 * sign-in email (sent by /api/auth/sign-in). Returns a login the plugin keeps
 * in the Mac's keychain. Accounts are invite-only, as in the browser.
 */
export const POST = handle(
  async (request: Request) => {
    await connection();
    if (!isHosted()) throw new AppError(404, "NOT_FOUND", "Sign-in is only used by the hosted version.");
    const body = await readJson(request);
    const email = normalizeEmail(body.email);
    const code = typeof body.code === "string" ? body.code.replace(/\s+/g, "") : "";
    if (!email || !CODE.test(code)) throw badRequest("Enter your email and the code from the sign-in email.");
    const { data, error } = await plainSupabase().auth.verifyOtp({ email, token: code, type: "email" });
    if (error) {
      if (error.status === 429) throw new AppError(429, "TOO_MANY_REQUESTS", "Too many tries. Wait a few minutes, then try again.");
      throw new AppError(400, "CODE_INVALID", "That code is wrong or has expired. Ask for a new email and try again.");
    }
    return Response.json({ login: toLogin(data.session) });
  },
  { signedOut: true },
);
