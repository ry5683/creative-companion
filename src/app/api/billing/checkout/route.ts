import { checkoutFor } from "@/lib/billing/account";
import { readPaidPlan } from "@/lib/billing/stripe";
import { currentUser } from "@/lib/auth";
import { badRequest } from "@/lib/errors";
import { handle, readJson } from "@/lib/http";

/**
 * Starts paying for a plan: `{ plan: "creator" | "studio", interval: "month" | "year" }`.
 * Replies `{ url }`, Stripe's checkout page, or the billing page for
 * someone who already pays (to switch plans there).
 */
export const POST = handle(async (request: Request) => {
  const body = await readJson(request);
  const plan = readPaidPlan(body.plan);
  if (!plan) throw badRequest("Pick Creator or Studio.");
  const interval = body.interval === "year" ? "year" : "month";
  const user = await currentUser();
  const url = await checkoutFor(request, plan, interval, user?.email ?? null);
  return Response.json({ url }, { headers: { "Cache-Control": "no-store" } });
});
