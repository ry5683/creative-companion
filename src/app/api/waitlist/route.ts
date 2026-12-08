import { AppError, badRequest } from "@/lib/errors";
import { checkBodySize, handle, readJson } from "@/lib/http";
import { recordSiteVisit } from "@/lib/analytics";
import { normalizeEmail } from "@/lib/auth";
import { currentGate, publicKey, visitorCode } from "@/lib/publicLimits";

/**
 * "Request early access" on the landing page. Adds the email to the
 * early-access list (supabase/migrations/*_public_site.sql); the founder
 * invites people from there with `npm run accounts -- add <email>`. The
 * reply is the same whether or not the email was already on the list, so
 * the form can't be used to find out who signed up.
 */
export const POST = handle(
  async (request: Request) => {
    checkBodySize(request, 2 * 1024, "That's too much to send.");
    const body = await readJson(request);
    // The hidden field people can't see; bots fill it in. They get the usual reply and nothing is saved.
    if (typeof body.website === "string" && body.website.length > 0) return Response.json({ ok: true });
    const email = normalizeEmail(body.email);
    if (!email) throw badRequest("That doesn't look like an email address.");
    const gate = currentGate();
    if (!gate) throw new AppError(503, "WAITLIST_OFF", "Sign-ups aren't open right now. Please try again later.");
    const visitor = visitorCode(request, publicKey() ?? "no-key");
    await gate.joinWaitlist(visitor, email);
    await recordSiteVisit(request, visitor, "early");
    return Response.json({ ok: true }, { headers: { "Cache-Control": "no-store" } });
  },
  { signedOut: true },
);
