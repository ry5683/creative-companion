import { connection } from "next/server";
import { handle } from "@/lib/http";
import { featuresOn } from "@/lib/readinessServer";

/**
 * The features that work end to end right now (lib/readiness.ts), so the
 * page shows only those. Names only: what's missing is for the founder's
 * admin board. Signed in only (handle() checks).
 */
export const GET = handle(async () => {
  await connection();
  return Response.json({ on: await featuresOn() }, { headers: { "Cache-Control": "no-store" } });
});
