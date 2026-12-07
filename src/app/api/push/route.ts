import { handle, readJson } from "@/lib/http";
import { pushKeys } from "@/lib/social/notify";
import { removeDevice, saveDevice } from "@/lib/social/publishServer";

const noStore = { headers: { "Cache-Control": "no-store" } };

/** The key browsers need to turn notifications on, or null when this app can't send them yet. */
export const GET = handle(async () => Response.json({ publicKey: pushKeys()?.publicKey ?? null }, noStore));

/** This device gets a notification when a planned post is ready: `{ endpoint, keys: { p256dh, auth } }`, as the browser gives it. */
export const POST = handle(async (request: Request) => {
  await saveDevice(await readJson(request));
  return Response.json({ ok: true }, noStore);
});

/** This device stops getting them: `{ endpoint }`. */
export const DELETE = handle(async (request: Request) => {
  await removeDevice((await readJson(request)).endpoint);
  return Response.json({ ok: true }, noStore);
});
