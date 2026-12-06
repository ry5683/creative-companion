import { connection } from "next/server";
import { currentPlan } from "@/lib/billing/plan";
import { handle } from "@/lib/http";

/** The signed-in person's plan and how much of it they've used, for Settings and the upgrade sheet. */
export const GET = handle(async () => {
  await connection();
  return Response.json({ plan: await currentPlan() }, { headers: { "Cache-Control": "no-store" } });
});
