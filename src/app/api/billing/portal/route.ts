import { portalFor } from "@/lib/billing/account";
import { handle } from "@/lib/http";

/** Opens Stripe's billing page (change plan, card, invoices, cancel). Replies `{ url }`. */
export const POST = handle(async (request: Request) => {
  const url = await portalFor(request);
  return Response.json({ url }, { headers: { "Cache-Control": "no-store" } });
});
