import { badRequest } from "@/lib/errors";
import { handle, readJson } from "@/lib/http";
import { addStandingAsk, getSettings, removeStandingAsk } from "@/lib/settings";

const noStore = { headers: { "Cache-Control": "no-store" } };

/** Your standing asks ("always make a carousel and a blog for weddings"; lib/standingAsks.ts), as Teach me lists them. */
export const GET = handle(async () => Response.json({ asks: (await getSettings()).standing }, noStore));

/** Keeps a new standing ask: `{ text, make, match }`. */
export const POST = handle(async (request: Request) => Response.json(await addStandingAsk(await readJson(request)), noStore));

/** Forgets one (?id=). */
export const DELETE = handle(async (request: Request) => {
  const id = new URL(request.url).searchParams.get("id");
  if (!id) throw badRequest("Say which one to forget.");
  return Response.json({ asks: await removeStandingAsk(id) }, noStore);
});
