import { requireFeature } from "@/lib/billing/plan";
import { handle, readJson } from "@/lib/http";
import { perPersonLimit } from "@/lib/limits";
import { fetchSiteInfo } from "@/lib/site/fetchSite";

/**
 * Each read makes this server download a page from another site, so it is
 * capped: people connect their site once or twice, not hundreds of times.
 */
const checkLimit = perPersonLimit(20, 60 * 60 * 1000, "That's a lot of site checks in one hour. Please try again a little later.");

/** Reads the look of the person's own website (name, menu, colors, fonts) for the blog preview. */
export const POST = handle(async (request: Request) => {
  const body = await readJson(request);
  const address = typeof body.address === "string" ? body.address.slice(0, 300) : "";
  await requireFeature("siteMatch");
  checkLimit();
  return Response.json({ site: await fetchSiteInfo(address) });
});
