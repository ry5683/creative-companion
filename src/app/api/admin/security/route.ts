import { connection } from "next/server";
import { handle, readJson } from "@/lib/http";
import { loadAudit, markAuditSeen } from "@/lib/admin/alertsServer";

/** The Security section: changes to accounts their owners didn't make (?alerts=1 for only those that need a look). Founder only. */
export const GET = handle(async (request: Request) => {
  await connection();
  const alertsOnly = new URL(request.url).searchParams.get("alerts") === "1";
  return Response.json(await loadAudit(alertsOnly), { headers: { "Cache-Control": "no-store" } });
});

/** Marks every alert as looked at: { seen: true }. Founder only. */
export const POST = handle(async (request: Request) => {
  await connection();
  await readJson(request);
  await markAuditSeen();
  return Response.json({ ok: true });
});
