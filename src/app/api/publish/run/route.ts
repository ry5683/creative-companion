import { timingSafeEqual } from "node:crypto";
import { AppError } from "@/lib/errors";
import { handle } from "@/lib/http";
import { collectResults, runPublishing, runReady } from "@/lib/social/publishServer";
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
  // Posts that ask first or go out by hand: tell their people. Never in the way of posting.
  const ready = await runReady(20).catch((error: Error) => {
    console.error(`[ready] run failed: ${error.message?.slice(0, 200)}`);
    return { ready: 0, people: 0 };
  });
  const sent = await runPublishing(5);
  // Then how earlier posts did. Never in the way of posting: a problem here is logged and skipped.
  const results = await collectResults(10).catch((error: Error) => {
    console.error(`[results] run failed: ${error.message?.slice(0, 200)}`);
    return { read: 0, skipped: 0 };
  });
  return Response.json({ ...sent, ready, results }, { headers: { "Cache-Control": "no-store" } });
}

export const POST = handle(run, { signedOut: true });
/** Vercel's own cron jobs call with GET. */
export const GET = handle(run, { signedOut: true });

/** Instagram and Threads can take a while to get photos ready. */
export const maxDuration = 300;
