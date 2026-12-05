import { handle, readJson } from "@/lib/http";
import { fetchSiteInfo } from "@/lib/site/fetchSite";

/** Reads the look of the person's own website (name, menu, colors, fonts) for the blog preview. */
export const POST = handle(async (request: Request) => {
  const body = await readJson(request);
  const address = typeof body.address === "string" ? body.address.slice(0, 300) : "";
  return Response.json({ site: await fetchSiteInfo(address) });
});
