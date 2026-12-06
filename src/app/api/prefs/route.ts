import { connection } from "next/server";
import { handle, readJson } from "@/lib/http";
import { getPrefs, prefsOwner, savePrefs } from "@/lib/prefs";

/** Your settings in your account (see lib/prefs.ts). */
export const GET = handle(async () => {
  await connection();
  return Response.json({ prefs: await getPrefs(), owner: prefsOwner() });
});

/** Saves your settings to your account. The reply says whose account it is, so a browser never carries one person's settings into another's. */
export const PUT = handle(async (request: Request) => {
  return Response.json({ ...(await savePrefs(await readJson(request))), owner: prefsOwner() });
});
