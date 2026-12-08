import { connection } from "next/server";
import { normalizeEmail } from "@/lib/auth";
import { badRequest } from "@/lib/errors";
import { checkBodySize, handle, readJson } from "@/lib/http";
import { joinWithCode } from "@/lib/joining";
import { normalizeCode } from "@/lib/admin/invites";

/**
 * "I have an invite code" on the sign-in page: { code, email }. A working
 * code makes the account and emails a sign-in link, so the page goes on
 * exactly as after "Email me a sign-in link".
 */
export const POST = handle(
  async (request: Request) => {
    await connection();
    checkBodySize(request, 2 * 1024, "That's too much to send.");
    const body = await readJson(request);
    const email = normalizeEmail(body.email);
    if (!email) throw badRequest("Enter a valid email address.");
    const code = normalizeCode(body.code);
    if (!code) throw badRequest("Type the invite code you were given, such as CC-7KQ4-M2XD.");
    await joinWithCode(request, code, email);
    return Response.json(
      { sent: true, message: "You're in. A sign-in link is on its way to your email. It works once and expires in an hour." },
      { headers: { "Cache-Control": "no-store" } },
    );
  },
  { signedOut: true },
);
