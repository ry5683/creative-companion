import { isHosted } from "./storage";

/**
 * The server's key for the signed-out database functions (client review
 * links, plan lookups, publishing and the Insights counts). Hosted it is
 * CC_DEMO_KEY, whose sha256 is kept in public.public_limits.key_hash
 * (docs/deployment.md). Locally a fixed stand-in is fine: there is no
 * database to protect.
 */
export function publicKey(): string | null {
  const key = process.env.CC_DEMO_KEY?.trim();
  if (key) return key;
  return isHosted() ? null : "local-only";
}
