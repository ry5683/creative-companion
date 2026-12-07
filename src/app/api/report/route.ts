import { requireFeature } from "@/lib/billing/plan";
import { badRequest } from "@/lib/errors";
import { creatorParam } from "@/lib/creatorParam";
import { handle } from "@/lib/http";
import { readMonth } from "@/lib/monthlyReport";
import { monthlyReportFor, monthlyResultsFor, reportVoices } from "@/lib/monthlyReportServer";

/**
 * The monthly report (Studio) for ?month=YYYY-MM and ?creator= (the
 * photographer by default, or a client voice). ?tz= is the browser's
 * getTimezoneOffset(), so the month starts at the photographer's midnight.
 */
export const GET = handle(async (request: Request) => {
  await requireFeature("monthlyReport");
  const params = new URL(request.url).searchParams;
  const month = readMonth(params.get("month"));
  if (!month) throw badRequest("Pick a month.");
  const tz = Number(params.get("tz") ?? 0);
  const offset = Number.isInteger(tz) && Math.abs(tz) <= 14 * 60 ? tz : 0;
  const creator = creatorParam(request);
  const [report, results, voices] = await Promise.all([monthlyReportFor(creator, month, offset), monthlyResultsFor(creator, month, offset), reportVoices()]);
  return Response.json({ report, results, voices }, { headers: { "Cache-Control": "no-store" } });
});
