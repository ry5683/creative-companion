import { connection } from "next/server";
import { isConnectApp } from "@/lib/connectCodes";
import { redeemConnectCode } from "@/lib/connectServer";
import { rateLimiter } from "@/lib/email";
import { AppError } from "@/lib/errors";
import { handle, readJson } from "@/lib/http";

/**
 * The Lightroom plugin's and the Resolve script's sign-in with a connect
 * code from the app (Settings > Export from > Connect), instead of the
 * emailed code (/api/plugin/verify). Returns the same kind of login.
 *
 * Signed out by nature, so tries are capped per address, and in total on
 * this server instance, to make guessing codes pointless.
 */

const MINUTES_10 = 10 * 60 * 1000;
const perAddress = rateLimiter(10, MINUTES_10);
const overall = rateLimiter(300, MINUTES_10);
const TOO_MANY = new AppError(429, "TOO_MANY_REQUESTS", "Too many tries. Wait a few minutes, then try again.");

/** The caller's address as the host reports it (Vercel puts it first in x-forwarded-for). */
function address(request: Request): string {
  const forwarded = request.headers.get("x-forwarded-for")?.split(",")[0]?.trim();
  return forwarded || request.headers.get("x-real-ip")?.trim() || "unknown";
}

export const POST = handle(
  async (request: Request) => {
    await connection();
    if (!perAddress(address(request)) || !overall("all")) throw TOO_MANY;
    const body = await readJson(request);
    const app = isConnectApp(body.app) ? body.app : "lightroom";
    return Response.json({ login: await redeemConnectCode(body.code, app) });
  },
  { signedOut: true },
);
