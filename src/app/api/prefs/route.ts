import { connection } from "next/server";
import { handle, readJson } from "@/lib/http";
import { getPrefs, prefsOwner, savePrefs } from "@/lib/prefs";

/** Your settings in your account (see lib/prefs.ts). */
export const GET = handle(async () => {
  await connection();
  return Response.json({ prefs: await getPrefs(), owner: prefsOwner() });
});

export const PUT = handle(async (request: Request) => {
  return Response.json({ ...(await savePrefs(await readJson(request))), owner: prefsOwner() });
});
