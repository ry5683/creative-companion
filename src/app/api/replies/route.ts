import { handle } from "@/lib/http";
import { replies } from "@/lib/social/repliesServer";

const noStore = { headers: { "Cache-Control": "no-store" } };

/**
 * The replies inbox (Studio). `?refresh=1` reads each connected account
 * again first (at most every couple of minutes per platform; `force=1`
 * reads it now) and drafts a reply to anything new.
 */
export const GET = handle(async (request: Request) => {
  const query = new URL(request.url).searchParams;
  return Response.json(await replies({ refresh: query.get("refresh") === "1", force: query.get("force") === "1" }), noStore);
});
