import { connectCodeState, startConnectCode, CONNECT_OFF } from "@/lib/connectServer";
import { featureOn } from "@/lib/readinessServer";
import { AppError } from "@/lib/errors";
import { handle } from "@/lib/http";
import { perPersonLimit } from "@/lib/limits";
import { getStorage, isHosted } from "@/lib/storage";
import { SupabaseStorage } from "@/lib/supabaseStorage";

/**
 * Settings > Export from > Connect: a one-time code the Lightroom plugin or
 * the Resolve script takes instead of a sign-in email (see
 * src/lib/connectServer.ts).
 *
 * POST makes a new code. GET ?code=… says whether it has been used yet;
 * GET alone, whether connecting from here is switched on.
 */

const checkLimit = perPersonLimit(20, 60 * 60 * 1000, "That's a lot of codes in one hour. Please try again a little later.");

function signedIn(): SupabaseStorage {
  const storage = getStorage();
  if (!(storage instanceof SupabaseStorage)) throw CONNECT_OFF;
  return storage;
}

export const POST = handle(async () => {
  if (!isHosted()) throw new AppError(404, "NOT_FOUND", "On this computer the plugin needs no sign-in.");
  if (!(await featureOn("connectCodes"))) throw CONNECT_OFF;
  checkLimit();
  return Response.json(await startConnectCode(signedIn()));
});

export const GET = handle(async (request: Request) => {
  if (!isHosted()) throw new AppError(404, "NOT_FOUND", "On this computer the plugin needs no sign-in.");
  const code = new URL(request.url).searchParams.get("code");
  // No code: whether connecting from here works end to end (lib/readiness.ts), so Settings only offers what works.
  if (code === null) return Response.json({ available: await featureOn("connectCodes") });
  return Response.json(await connectCodeState(signedIn(), code));
});
