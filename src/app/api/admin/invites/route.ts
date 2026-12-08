import { connection } from "next/server";
import { normalizeEmail } from "@/lib/auth";
import { badRequest } from "@/lib/errors";
import { handle, readJson } from "@/lib/http";
import { siteAddress } from "@/lib/letIn";
import { isHosted } from "@/lib/storage";
import { normalizeCode } from "@/lib/admin/invites";
import { approve, createCode, decline, loadInvites, makeCode, setCodeActive, setTester } from "@/lib/admin/invitesServer";

/** The Invites section: requests, invite codes and tester requests. Founder only. */
export const GET = handle(async () => {
  await connection();
  return Response.json(await loadInvites(), { headers: { "Cache-Control": "no-store" } });
});

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * One thing the founder did, by `action`:
 * - approve { email }: makes the account and emails the invitation (also how to invite anyone directly)
 * - decline { email }
 * - code { code?, label?, maxUses, expiresInDays? }: a new invite code (made up for you when left out)
 * - code-active { code, active }
 * - tester { userId, on }
 * Founder only (lib/admin/server: adminDb).
 */
export const POST = handle(async (request: Request) => {
  await connection();
  const body = await readJson(request);
  switch (body.action) {
    case "approve":
    case "decline": {
      const email = normalizeEmail(body.email);
      if (!email) throw badRequest("That doesn't look like an email address.");
      if (body.action === "decline") {
        await decline(email);
        return Response.json({ ok: true });
      }
      const { emailed } = await approve(email, siteAddress(request));
      return Response.json({ ok: true, emailed });
    }
    case "code": {
      const code = body.code ? normalizeCode(body.code) : makeCode();
      if (!code) throw badRequest("A code is 4 to 32 letters, numbers or dashes.");
      const maxUses = Number(body.maxUses);
      if (!Number.isInteger(maxUses) || maxUses < 1 || maxUses > 10000) throw badRequest("How many people can use it? Pick 1 to 10,000.");
      const days = body.expiresInDays == null || body.expiresInDays === "" ? null : Number(body.expiresInDays);
      if (days !== null && (!Number.isInteger(days) || days < 1 || days > 365)) throw badRequest("It can last 1 to 365 days, or leave it open.");
      const label = typeof body.label === "string" ? body.label.trim().slice(0, 80) || null : null;
      await createCode({ code, label, maxUses, expiresInDays: days });
      return Response.json({ ok: true, code });
    }
    case "code-active": {
      const code = normalizeCode(body.code);
      if (!code) throw badRequest("Which code?");
      await setCodeActive(code, body.active === true);
      return Response.json({ ok: true });
    }
    case "tester": {
      const userId = typeof body.userId === "string" ? body.userId : "";
      // The local sample's made-up people have readable ids.
      if (!UUID.test(userId) && (isHosted() || !userId.startsWith("sample-"))) throw badRequest("Which person?");
      await setTester(userId, body.on === true);
      return Response.json({ ok: true });
    }
    default:
      throw badRequest("What should happen?");
  }
});
