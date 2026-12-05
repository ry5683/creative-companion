import { handle, readJson } from "@/lib/http";
import { suggestNames } from "@/lib/newShoot";

/** An AI call: room for a slow reply on the host (see tests/hosted.test.ts). */
export const maxDuration = 300;

/**
 * Names for a shoot that isn't made yet (New shoot): `{ photos, note,
 * client, declined, creatorId }`, with up to six small JPEG copies of its
 * photos as base64. Replies `{ names, why, seen }`.
 */
export const POST = handle(async (request: Request) => Response.json(await suggestNames(await readJson(request))));
