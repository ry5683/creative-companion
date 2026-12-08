import { connection } from "next/server";
import { handle, readJson } from "@/lib/http";
import { changeShootGroups, getShootGroups } from "@/lib/shootGroups";

/** Your shoot groups and which shoot is in which (see lib/shootGroups.ts). */
export const GET = handle(async () => {
  await connection();
  return Response.json(await getShootGroups());
});

/** One change: add, rename or remove a group, or move a shoot. Replies with all the groups as they are now. */
export const POST = handle(async (request: Request) => Response.json(await changeShootGroups(await readJson(request))));
