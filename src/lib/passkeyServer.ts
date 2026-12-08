import type { SupabaseClient } from "@supabase/supabase-js";
import { serverSupabase } from "./auth";
import { AppError, badRequest } from "./errors";
import { passkeysOn } from "./signInOptions";
import { isHosted } from "./storage";

/**
 * Passkeys (Face ID, Touch ID, a fingerprint or Windows Hello) through
 * Supabase Auth. Server only.
 *
 * A passkey is a key pair made by the phone or computer: the private half
 * never leaves the device (or the person's iCloud Keychain or Google
 * Password Manager), and it only works on this website's address, so it
 * cannot be phished or guessed.
 *
 * Every step runs here, on the server, with the cookie session, and the
 * browser only does the Face ID or fingerprint part (lib/passkeyBrowser).
 * That way a passkey sign-in sets the same httpOnly cookies as the email
 * link, and the browser never holds the session.
 *
 * Supabase lists passkeys as a beta, so they stay off unless CC_PASSKEYS=on.
 */

export const passkeysOff = () => new AppError(404, "PASSKEYS_OFF", "Passkeys aren't switched on yet.");

/** The cookie-session Supabase client, once passkeys are known to be on. */
export async function passkeySupabase(): Promise<SupabaseClient> {
  if (!isHosted() || !passkeysOn()) throw passkeysOff();
  return serverSupabase();
}

const CHALLENGE_ID = /^[A-Za-z0-9-]{8,100}$/;

/** The challenge id and the credential the browser sent back, checked for shape (Supabase checks the rest). */
export function readCeremony(body: Record<string, unknown>): { challengeId: string; credential: Record<string, unknown> } {
  const { challengeId, credential } = body;
  if (typeof challengeId !== "string" || !CHALLENGE_ID.test(challengeId)) throw badRequest("That passkey answer was incomplete. Try again.");
  if (typeof credential !== "object" || credential === null || Array.isArray(credential) || typeof (credential as { id?: unknown }).id !== "string") {
    throw badRequest("That passkey answer was incomplete. Try again.");
  }
  return { challengeId, credential: credential as Record<string, unknown> };
}

/** Supabase's passkey errors, in plain words. Logged by code only. */
export function passkeyError(error: { status?: number; code?: string }, during: "sign-in" | "add"): AppError {
  const code = error.code ?? "";
  if (error.status === 429) return new AppError(429, "TOO_MANY_REQUESTS", "Too many tries. Wait a few minutes, then try again.");
  if (code === "passkey_disabled") return passkeysOff();
  if (code === "webauthn_challenge_expired" || code === "webauthn_challenge_not_found") {
    return new AppError(400, "PASSKEY_EXPIRED", "That took a little too long. Try again.");
  }
  if (during === "add") {
    if (code === "webauthn_credential_exists") return new AppError(409, "PASSKEY_EXISTS", "This device already has a passkey for your account.");
    if (code === "too_many_passkeys") return new AppError(409, "TOO_MANY_PASSKEYS", "You have as many passkeys as an account can have. Remove one first.");
  } else if (code === "webauthn_credential_not_found" || code === "webauthn_verification_failed") {
    return new AppError(400, "PASSKEY_UNKNOWN", "That passkey isn't on any account here. Sign in with your email, then add a passkey in Settings.");
  }
  console.error(`Passkey ${during} failed: ${error.status ?? ""} ${code}`);
  return new AppError(400, "PASSKEY_FAILED", "The passkey didn't work. Try again, or sign in with your email.");
}
