import { timingSafeEqual } from "node:crypto";
import { isHosted } from "./storage";

/**
 * Whether a call comes from the scheduled job or the database (hosted:
 * `Authorization: Bearer <CC_CRON_SECRET>`, compared in constant time).
 * Locally there is no job, so the open app may call. Server only.
 */
export function cronAllowed(request: Request): boolean {
  if (!isHosted()) return true;
  const secret = process.env.CC_CRON_SECRET?.trim();
  const sent = request.headers.get("authorization")?.replace(/^Bearer\s+/i, "") ?? "";
  if (!secret || !sent) return false;
  const a = Buffer.from(secret);
  const b = Buffer.from(sent);
  return a.length === b.length && timingSafeEqual(a, b);
}
