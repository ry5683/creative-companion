import { rateLimiter } from "./email";
import { AppError } from "./errors";
import { getStorage, isHosted } from "./storage";
import { SupabaseStorage } from "./supabaseStorage";

/**
 * Caps on routes that cost money or reach out to other sites but are not
 * AI calls (AI calls go through the usage ledger in ./usage instead).
 *
 * Each cap counts per signed-in person, on this server instance. That is
 * not exact on a host that runs several instances, but it stops a stuck
 * loop in the page, or someone scripting a route, from running up a bill.
 */

/** Who is asking: the signed-in person's id when hosted, one shared name locally. */
function requester(): string {
  if (!isHosted()) return "local";
  const storage = getStorage();
  return storage instanceof SupabaseStorage ? storage.userId : "unknown";
}

/**
 * Makes a check that throws "too many requests" once a person has used
 * `limit` requests within `windowMs`. Call it at the top of a route.
 */
export function perPersonLimit(limit: number, windowMs: number, message: string): () => void {
  const allow = rateLimiter(limit, windowMs);
  return () => {
    if (!allow(requester())) throw new AppError(429, "TOO_MANY_REQUESTS", message);
  };
}
