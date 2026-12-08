import { connection } from "next/server";
import { FOUNDER_ONLY } from "@/lib/admin/server";
import { isFounder } from "@/lib/founder";
import { handle } from "@/lib/http";
import { featureReport } from "@/lib/readinessServer";

/**
 * The admin board's Setup section: every feature that waits on a setup
 * step, whether people can see it yet, and what's still to do. Founder
 * only. Works before the admin board's own migration is run, since it
 * reads no admin tables. ?fresh=1 checks again now instead of using the
 * last minute's answers.
 */
export const GET = handle(async (request: Request) => {
  await connection();
  if (!(await isFounder())) throw FOUNDER_ONLY;
  const fresh = new URL(request.url).searchParams.get("fresh") === "1";
  return Response.json({ features: await featureReport(fresh) }, { headers: { "Cache-Control": "no-store" } });
});
