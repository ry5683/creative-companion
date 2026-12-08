import { connection } from "next/server";
import { requireFeature } from "@/lib/billing/plan";
import { handle } from "@/lib/http";
import { forgetVendor, getVendors } from "@/lib/vendors";

/** The vendors credited on past shoots, most used first (see lib/vendors.ts). */
export const GET = handle(async () => {
  await connection();
  await requireFeature("credits");
  return Response.json({ vendors: await getVendors() });
});

/** Forgets one vendor: `DELETE /api/vendors?id=<id>`. Replies with the list as it is now. */
export const DELETE = handle(async (request: Request) => {
  await requireFeature("credits");
  return Response.json({ vendors: await forgetVendor(new URL(request.url).searchParams.get("id")) });
});
