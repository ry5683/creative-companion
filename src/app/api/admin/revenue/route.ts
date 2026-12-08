import { connection } from "next/server";
import { handle } from "@/lib/http";
import { loadRevenue } from "@/lib/admin/revenueServer";

/** Your revenue from Stripe for the admin board (lib/admin/revenue.ts). Founder only. */
export const GET = handle(async (request: Request) => {
  await connection();
  const asked = Number(new URL(request.url).searchParams.get("days") ?? 28);
  const days = Number.isInteger(asked) && asked >= 1 && asked <= 365 ? asked : 28;
  return Response.json({ revenue: await loadRevenue(days) }, { headers: { "Cache-Control": "no-store" } });
});
