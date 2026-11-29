import { handle } from "@/lib/http";

/**
 * The page reports activity here while the photographer is busy without
 * sending anything else (reading, or editing in Lightroom). Signing in is
 * checked, and the activity noted, by handle() before this runs.
 */
export const POST = handle(async () => Response.json({ active: true }));
