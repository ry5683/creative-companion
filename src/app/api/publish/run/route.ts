import { timingSafeEqual } from "node:crypto";
import { AppError } from "@/lib/errors";
import { handle } from "@/lib/http";
import { runPublishing } from "@/lib/social/publishServer";
import { isHosted } from "@/lib/storage";

/**
 * Sends the posts that are due. Hosted, a scheduled job calls this every
 * minute with `Authorization: Bearer <CC_CRON_SECRET>` (docs/publishing.md);
 * nobody is signed in. Locally, the open app calls it.
 */
function allowed(request: Request): boolean {
  if (!isHosted()) return true;
  const secret = process.env.CC_CRON_SECRET?.trim();
  const sent = request.headers.get("authorization")?.replace(/^Bearer\s+/i, "") ?? "";
  if (!secret || !sent) return false;
  const a = Buffer.from(secret);
  const b = Buffer.from(sent);
  return a.length === b.length && timingSafeEqual(a, b);
}

async function run(request: Request): Promise<Response> {
  if (!allowed(request)) throw new AppError(401, "NOT_ALLOWED", "Not allowed.");
  return Response.json(await runPublishing(5), { headers: { "Cache-Control": "no-store" } });
}

export const POST = handle(run, { signedOut: true });
/** Vercel's own cron jobs call with GET. */
export const GET = handle(run, { signedOut: true });

/** Instagram and Threads can take a while to get photos ready. */
export const maxDuration = 300;
