import { handle, readJson } from "@/lib/http";
import { calendar, readScheduleRequest, schedule } from "@/lib/social/publishServer";

const noStore = { headers: { "Cache-Control": "no-store" } };

/** The calendar: every post scheduled, sent or not sent, and the connected accounts. */
export const GET = handle(async () => Response.json(await calendar(), noStore));

/** Puts a post on the calendar for each platform picked (Studio). `at` can be "now". */
export const POST = handle(async (request: Request) => Response.json(await schedule(readScheduleRequest(await readJson(request))), noStore));
