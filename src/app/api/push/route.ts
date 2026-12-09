import { handle, readJson } from "@/lib/http";
import { featureOn } from "@/lib/readinessServer";
import { apnsKeys } from "@/lib/social/apns";
import { pushKeys } from "@/lib/social/notify";
import { removeDevice, saveDevice } from "@/lib/social/publishServer";

const noStore = { headers: { "Cache-Control": "no-store" } };

/**
 * The key browsers need to turn notifications on, or null until they work end to end (lib/readiness.ts),
 * and whether the iPhone app can have them (Apple's keys, lib/social/apns.ts).
 */
export const GET = handle(async () =>
  Response.json(
    {
      publicKey: (await featureOn("push")) ? (pushKeys()?.publicKey ?? null) : null,
      apple: apnsKeys() !== null && (await featureOn("planReminders")),
    },
    noStore,
  ),
);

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
