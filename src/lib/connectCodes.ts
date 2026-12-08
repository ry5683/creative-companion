import { createHash, randomInt } from "node:crypto";

/**
 * Connect codes: how someone already signed in to the app signs the
 * Lightroom plugin or the Resolve script in without a sign-in email
 * (Settings > Export from > Connect). The app shows a code such as
 * KMTR-QWHX; the plugin trades it once for its own login.
 *
 * Letters only, so a code can never be mistaken for the 6-digit code in the
 * sign-in email (the plugin and the script accept both in the same box),
 * and without I and O, which read like 1 and 0. 24^8 is about 110 billion
 * codes; with a code living 10 minutes, one at a time per person, and
 * tries capped per address (/api/plugin/redeem), guessing one is hopeless.
 */

export const CONNECT_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ";
export const CONNECT_LENGTH = 8;
/** How long a code works. The database enforces the same (start_connect_code). */
export const CONNECT_MINUTES = 10;

export type ConnectApp = "lightroom" | "resolve";
export const isConnectApp = (value: unknown): value is ConnectApp => value === "lightroom" || value === "resolve";

/** A new random code, as shown: "KMTR-QWHX". */
export function makeConnectCode(): string {
  let raw = "";
  for (let i = 0; i < CONNECT_LENGTH; i++) raw += CONNECT_ALPHABET[randomInt(CONNECT_ALPHABET.length)];
  return `${raw.slice(0, 4)}-${raw.slice(4)}`;
}

/**
 * What someone typed, as the bare 8 letters, or null when it can't be a
 * connect code. Forgiving of case, spaces and dashes.
 */
export function normalizeConnectCode(input: unknown): string | null {
  if (typeof input !== "string" || input.length > 40) return null;
  const bare = input.toUpperCase().replace(/[\s-]+/g, "");
  if (bare.length !== CONNECT_LENGTH) return null;
  for (const c of bare) if (!CONNECT_ALPHABET.includes(c)) return null;
  return bare;
}

/** The only form kept in the database. */
export function hashConnectCode(bare: string): string {
  return createHash("sha256").update(`cc-connect:${bare}`).digest("hex");
}
