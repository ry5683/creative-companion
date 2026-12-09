import { connection } from "next/server";
import { AppError } from "@/lib/errors";
import { handle } from "@/lib/http";
import { cronAllowed } from "@/lib/cronSecret";
import { sendAlerts } from "@/lib/admin/alertsServer";
import { siteAddress } from "@/lib/letIn";

/**
 * The database calls this the moment a security alert is written (pg_net,
 * docs/admin-board.md "Security"), with `Authorization: Bearer
 * <CRON_SECRET or CC_CRON_SECRET>`. It sends whatever alerts haven't gone yet. Nobody is
 * signed in; the body is ignored, so the call carries nothing to trust.
 */
export const POST = handle(
  async (request: Request) => {
    await connection();
    if (!cronAllowed(request)) throw new AppError(401, "NOT_ALLOWED", "Not allowed.");
    const sent = await sendAlerts(siteAddress(request));
    return Response.json({ alerts: sent.alerts }, { headers: { "Cache-Control": "no-store" } });
  },
  { signedOut: true },
);
