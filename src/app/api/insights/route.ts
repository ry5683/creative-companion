import { funnelReport, summarize } from "@/lib/analytics";
import { AppError } from "@/lib/errors";
import { isFounder } from "@/lib/founder";
import { handle } from "@/lib/http";

/** The founder's funnel and retention numbers (lib/analytics.ts). Counts only: nothing in them names anyone. */
export const GET = handle(async (request: Request) => {
  if (!(await isFounder())) throw new AppError(403, "FOUNDER_ONLY", "This page is for the person running Creative Companion.");
  const days = Number(new URL(request.url).searchParams.get("days") ?? 28);
  const report = await funnelReport(Number.isInteger(days) && days >= 1 && days <= 365 ? days : 28);
  if (!report) throw new AppError(503, "INSIGHTS_OFF", "Insights need the database update and CC_DEMO_KEY (docs/deployment.md).");
  return Response.json({ summary: summarize(report) }, { headers: { "Cache-Control": "no-store" } });
});
