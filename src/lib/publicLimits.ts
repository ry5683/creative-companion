import { createHmac } from "node:crypto";
import { rateLimiter } from "./email";
import { AppError } from "./errors";
import { isHosted } from "./storage";

/**
 * Limits for the public website (the landing page's demo and the
 * early-access list), where visitors are signed out.
 *
 * Hosted, the limits are kept in the database
 * (supabase/migrations/*_public_site.sql), so they hold across every server
 * instance: per visitor per day, and a hard daily total for the demo. Run
 * locally there is one server, so a simple in-memory count does.
 *
 * A visitor is known only by `visitorCode()`: a keyed hash of their
 * connection and today's date. It changes daily and cannot be turned back
 * into an IP address, and the IP itself is never stored.
 */

export type PublicGate = {
  /** Counts one demo run, or throws a friendly "limit reached" AppError. */
  startDemo(visitor: string): Promise<void>;
  /** Adds an email to the early-access list (once), or throws. */
  joinWaitlist(visitor: string, email: string): Promise<void>;
};

export const DEMO_VISITOR_LIMIT = new AppError(
  429,
  "DEMO_VISITOR_LIMIT",
  "That's today's three tries. Here's how it works for one of our example photographers instead.",
);
export const DEMO_DAILY_LIMIT = new AppError(
  429,
  "DEMO_DAILY_LIMIT",
  "The live demo is resting for today. Here's how it works for one of our example photographers instead.",
);
export const DEMO_OFF = new AppError(503, "DEMO_OFF", "The live demo isn't switched on right now. Here's an example instead.");
const WAITLIST_LIMIT = new AppError(429, "WAITLIST_LIMIT", "That's a lot of sign-ups from here today. Please try again tomorrow.");

/**
 * The visitor's daily code: HMAC(key, address + browser + UTC date), 32 hex
 * characters. On Vercel, x-forwarded-for is set by Vercel itself (a value
 * sent by the visitor is replaced), so its first entry is the real address.
 */
export function visitorCode(request: Request, key: string, now = new Date()): string {
  const address = request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || request.headers.get("x-real-ip") || "local";
  const browser = (request.headers.get("user-agent") ?? "").slice(0, 200);
  const day = now.toISOString().slice(0, 10);
  return createHmac("sha256", key).update(`${address}\n${browser}\n${day}`).digest("hex").slice(0, 32);
}

/** The server's key for the public functions. Locally a fixed stand-in is fine: there is no database to protect. */
export function publicKey(): string | null {
  const key = process.env.CC_DEMO_KEY?.trim();
  if (key) return key;
  return isHosted() ? null : "local-only";
}

/** The database-backed gate, reached as a signed-out (anon) client that proves itself with CC_DEMO_KEY. */
export function databaseGate(key: string): PublicGate {
  const call = async (fn: string, args: Record<string, string>) => {
    const { plainSupabase } = await import("./auth");
    const { error } = await plainSupabase().rpc(fn, { p_key: key, ...args });
    if (!error) return;
    if (error.message.includes("cc_demo_visitor_limit")) throw DEMO_VISITOR_LIMIT;
    if (error.message.includes("cc_demo_daily_limit")) throw DEMO_DAILY_LIMIT;
    if (error.message.includes("cc_waitlist_limit")) throw WAITLIST_LIMIT;
    // A wrong or missing key, or the migration not applied: fail closed.
    console.error(`[public site] ${fn} failed: ${error.code ?? ""} ${error.message.slice(0, 200)}`);
    throw fn === "start_demo_run"
      ? DEMO_OFF
      : new AppError(503, "WAITLIST_OFF", "Sign-ups aren't open right now. Please try again later.");
  };
  return {
    startDemo: (visitor) => call("start_demo_run", { p_visitor: visitor }),
    joinWaitlist: (visitor, email) => call("join_waitlist", { p_visitor: visitor, p_email: email }),
  };
}

/** Local runs: the same rules, counted in memory. The early-access list is only printed. */
export function memoryGate(perVisitor = 3, total = 300): PublicGate {
  const DAY = 24 * 60 * 60 * 1000;
  const visitorAllows = rateLimiter(perVisitor, DAY);
  const totalAllows = rateLimiter(total, DAY);
  const waitlistAllows = rateLimiter(5, DAY);
  return {
    async startDemo(visitor) {
      // Checked in this order so a visitor at their limit doesn't use up the total.
      if (!visitorAllows(visitor)) throw DEMO_VISITOR_LIMIT;
      if (!totalAllows("all")) throw DEMO_DAILY_LIMIT;
    },
    async joinWaitlist(visitor) {
      if (!waitlistAllows(visitor)) throw WAITLIST_LIMIT;
      console.info("[public site] early-access request received (local run: not stored)");
    },
  };
}

let local: PublicGate | null = null;

/** The gate for this deployment, or null when the hosted key is missing (the demo then shows examples only). */
export function currentGate(): PublicGate | null {
  const key = publicKey();
  if (!key) return null;
  if (isHosted()) return databaseGate(key);
  local ??= memoryGate();
  return local;
}
