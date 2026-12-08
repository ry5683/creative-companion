import { connection } from "next/server";
import { normalizeEmail } from "@/lib/auth";
import { badRequest } from "@/lib/errors";
import { checkBodySize, handle, readJson } from "@/lib/http";
import { askForAccess } from "@/lib/joining";
import { cleanNote } from "@/lib/admin/invites";

/**
 * "Ask for access" on the sign-in page: { email, note? }. It lands in the
 * founder's Requests list on the admin board. The reply is the same whether
 * or not the email already has an account or asked before.
 */
export const POST = handle(
  async (request: Request) => {
    await connection();
    checkBodySize(request, 4 * 1024, "That's too much to send.");
    const body = await readJson(request);
    // The hidden field people can't see; bots fill it in. They get the usual reply and nothing is saved.
    if (typeof body.website === "string" && body.website.length > 0) return Response.json({ ok: true });
    const email = normalizeEmail(body.email);
    if (!email) throw badRequest("That doesn't look like an email address.");
    await askForAccess(request, email, "form", cleanNote(body.note));
    return Response.json({ ok: true }, { headers: { "Cache-Control": "no-store" } });
  },
  { signedOut: true },
);
