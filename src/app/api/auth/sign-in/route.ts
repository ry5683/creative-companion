import { connection } from "next/server";
import { normalizeEmail } from "@/lib/auth";
import { AppError, badRequest } from "@/lib/errors";
import { handle, readJson } from "@/lib/http";
import { noteSignInAttempt, sendSignInLink } from "@/lib/joining";
import { siteAddress } from "@/lib/letIn";
import { isHosted } from "@/lib/storage";

const SENT = {
  sent: true,
  message: "If that email has an account, a sign-in link is on its way. It works once and expires in an hour.",
};

/**
 * Emails a sign-in link. Accounts are invite-only, so no account is created
 * here, and the reply is the same whether or not the address has one, so it
 * cannot be used to find out who is a member. An address without an account
 * quietly becomes a request on the founder's admin board (lib/joining).
 */
export const POST = handle(
  async (request: Request) => {
    await connection();
    if (!isHosted()) throw new AppError(404, "NOT_FOUND", "Sign-in is only used by the hosted version.");
    const email = normalizeEmail((await readJson(request)).email);
    if (!email) throw badRequest("Enter a valid email address.");
    const sent = await sendSignInLink(email, siteAddress(request));
    if (!sent) await noteSignInAttempt(request, email);
    return Response.json(SENT);
  },
  { signedOut: true },
);
