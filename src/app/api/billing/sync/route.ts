import { connection } from "next/server";
import { syncMine } from "@/lib/billing/account";
import { currentPlan } from "@/lib/billing/plan";
import { handle } from "@/lib/http";

/**
 * Back from Stripe (checkout or the billing page): reads the signed-in
 * person's subscription from Stripe, records it, and replies with their
 * plan as GET /api/billing does. Only ever about the person asking.
 */
export const POST = handle(async () => {
  await connection();
  await syncMine();
  return Response.json({ plan: await currentPlan() }, { headers: { "Cache-Control": "no-store" } });
});
