import { createHmac } from "node:crypto";
import { rateLimiter } from "./email";
import { AppError } from "./errors";
import { isHosted } from "./storage";

/**
 * The server's key for the signed-out database functions (client review
 * links, plan lookups, publishing, the Insights counts and the landing
 * page's early-access list). Hosted it is CC_DEMO_KEY, whose sha256 is kept
 * in public.public_limits.key_hash (docs/deployment.md). Locally a fixed
 * stand-in is fine: there is no database to protect.
 */
export function publicKey(): string | null {
  const key = process.env.CC_DEMO_KEY?.trim();
  if (key) return key;
  return isHosted() ? null : "local-only";
}

/**
 * The visitor's daily code: HMAC(key, address + browser + UTC date), 32 hex
 * characters. It changes daily and can't be turned back into an IP address,
 * and the address itself is never stored. On Vercel, x-forwarded-for is set
 * by Vercel itself (a value sent by the visitor is replaced), so its first
 * entry is the real address.
 */
export function visitorCode(request: Request, key: string, now = new Date()): string {
  const address = request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || request.headers.get("x-real-ip") || "local";
  const browser = (request.headers.get("user-agent") ?? "").slice(0, 200);
  const day = now.toISOString().slice(0, 10);
  return createHmac("sha256", key).update(`${address}\n${browser}\n${day}`).digest("hex").slice(0, 32);
}

/** The early-access list on the landing page (signed-out visitors). */
export type WaitlistGate = {
  /** Adds an email to the early-access list (once), or throws a friendly AppError. */
  joinWaitlist(visitor: string, email: string): Promise<void>;
};

const WAITLIST_LIMIT = new AppError(429, "WAITLIST_LIMIT", "That's a lot of sign-ups from here today. Please try again tomorrow.");
const WAITLIST_OFF = new AppError(503, "WAITLIST_OFF", "Sign-ups aren't open right now. Please try again later.");

/**
 * Hosted: the list and its limit (5 a visitor a day) live in the database
 * (supabase/migrations/*_public_site.sql), reached as a signed-out (anon)
 * client that proves it's the server with CC_DEMO_KEY.
 */
export function databaseGate(key: string): WaitlistGate {
  return {
    async joinWaitlist(visitor, email) {
      const { plainSupabase } = await import("./auth");
      const { error } = await plainSupabase().rpc("join_waitlist", { p_key: key, p_visitor: visitor, p_email: email });
      if (!error) return;
      if (error.message.includes("cc_waitlist_limit")) throw WAITLIST_LIMIT;
      // A wrong or missing key, or the migration not applied: fail closed.
      console.error(`[public site] join_waitlist failed: ${error.code ?? ""} ${error.message.slice(0, 200)}`);
      throw WAITLIST_OFF;
    },
  };
}

/** Local runs: the same limit, counted in memory. The email is not kept, only noted. */
export function memoryGate(perVisitor = 5): WaitlistGate {
  const allows = rateLimiter(perVisitor, 24 * 60 * 60 * 1000);
  return {
    async joinWaitlist(visitor) {
      if (!allows(visitor)) throw WAITLIST_LIMIT;
      console.info("[public site] early-access request received (local run: not stored)");
    },
  };
}

let local: WaitlistGate | null = null;

/** The gate for this deployment, or null when the hosted key is missing (early access is then closed). */
export function currentGate(): WaitlistGate | null {
  const key = publicKey();
  if (!key) return null;
  if (isHosted()) return databaseGate(key);
  local ??= memoryGate();
  return local;
}
