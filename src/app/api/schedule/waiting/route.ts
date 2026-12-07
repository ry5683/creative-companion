import { handle } from "@/lib/http";
import { waitingCount } from "@/lib/social/publishServer";

/** How many posts are waiting for the person (asked first, or to post by hand), for the line on Home. */
export const GET = handle(async () => Response.json(await waitingCount(), { headers: { "Cache-Control": "no-store" } }));
