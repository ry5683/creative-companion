import { handle, readJson } from "@/lib/http";
import { readWeekScheduleRequest, scheduleWeek } from "@/lib/social/publishServer";

/** Puts a shoot's week plan on the calendar (Studio), replacing what that week put there before. */
export const POST = handle(async (request: Request) =>
  Response.json(await scheduleWeek(readWeekScheduleRequest(await readJson(request))), { headers: { "Cache-Control": "no-store" } }),
);
