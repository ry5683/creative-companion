import { handle } from "@/lib/http";
import { buildPerformanceSummary } from "@/lib/social/performance";
import { accountViews, measuredPosts } from "@/lib/social/publishServer";

/**
 * Returns YouTube-Analytics-style post performance and engagement metrics for the homepage.
 * Never throws on unconfigured social platforms (returns an empty summary with hasAccounts=false).
 */
export const GET = handle(async (request: Request) => {
  const daysRaw = Number(new URL(request.url).searchParams.get("days") ?? 28);
  const days = daysRaw === 7 || daysRaw === 28 || daysRaw === 90 ? daysRaw : 28;
  const [posts, accounts] = await Promise.all([
    measuredPosts(),
    accountViews().catch(() => []),
  ]);
  const hasAccounts = accounts.some((a) => a.connected);
  return Response.json(
    { summary: buildPerformanceSummary(posts, { days, hasAccounts }) },
    { headers: { "Cache-Control": "no-store" } },
  );
});
