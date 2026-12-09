import { timingSafeEqual } from "node:crypto";
import { isHosted } from "./storage";

/**
 * The secrets a scheduled caller may send. `CRON_SECRET` is the name Vercel's
 * own cron jobs send by themselves (vercel.json, "crons"); `CC_CRON_SECRET`
 * is the older name, still sent by a Supabase pg_cron job or the database's
 * security alerts if those were set up with it. Either works. Server only.
 */
function secrets(): string[] {
  return [process.env.CRON_SECRET, process.env.CC_CRON_SECRET].map((s) => s?.trim() ?? "").filter(Boolean);
}

/** Whether a scheduled caller can get in at all: one of the two secrets is set. */
export function cronSecret(): string | null {
  return secrets()[0] ?? null;
}

/**
 * Whether a call comes from the scheduled job or the database (hosted:
 * `Authorization: Bearer <secret>`, compared in constant time).
 * Locally there is no job, so the open app may call. Server only.
 */
export function cronAllowed(request: Request): boolean {
  if (!isHosted()) return true;
  const sent = request.headers.get("authorization")?.replace(/^Bearer\s+/i, "") ?? "";
  if (!sent) return false;
  const b = Buffer.from(sent);
  return secrets().some((secret) => {
    const a = Buffer.from(secret);
    return a.length === b.length && timingSafeEqual(a, b);
  });
}
