import { handle } from "@/lib/http";
import { waitingCount } from "@/lib/social/repliesServer";

/** How many people are waiting on an answer (for Home and the menu). Cheap: reads the saved inbox only. */
export const GET = handle(async () => Response.json(await waitingCount(), { headers: { "Cache-Control": "no-store" } }));
