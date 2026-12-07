import { requireFeature } from "@/lib/billing/plan";
import { handle } from "@/lib/http";
import { publishedForReport } from "@/lib/social/publishServer";

/**
 * Results (Studio): every post that went out through the app, with how it
 * did. The pages work out each measure from this (lib/postStats.ts), so
 * changing the period or opening a measure needs no new request.
 */
export const GET = handle(async () => {
  await requireFeature("autoPublish");
  const { publishedAts, measured } = await publishedForReport();
  return Response.json({ publishedAts, measured }, { headers: { "Cache-Control": "no-store" } });
});
