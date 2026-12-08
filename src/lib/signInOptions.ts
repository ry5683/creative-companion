/**
 * Which ways to sign in the sign-in page offers, besides the emailed link
 * and code (always there, as the fallback).
 *
 * Each one needs setting up in the Supabase dashboard first (see
 * docs/sign-in-options.md), so each is switched on here only once it is:
 *
 * - CC_SIGN_IN_WITH=apple,google  shows "Sign in with Apple" and/or
 *   "Sign in with Google". Order does not matter; unknown names are ignored.
 * - CC_PASSKEYS=on  shows "Sign in with a passkey" (Face ID, Touch ID,
 *   fingerprint or Windows Hello), and lets people add one in Settings.
 *
 * Read on the server at request time, so no browser code depends on them.
 */

export type Provider = "apple" | "google";

/** The settings read here; process.env in the app, a plain object in tests. */
type Env = Record<string, string | undefined>;

/** Apple first: Apple's rules ask that its button is no less prominent than any other. */
const ORDER: Provider[] = ["apple", "google"];

export function signInProviders(env: Env = process.env): Provider[] {
  const wanted = new Set(
    (env.CC_SIGN_IN_WITH ?? "")
      .split(",")
      .map((name) => name.trim().toLowerCase())
      .filter(Boolean),
  );
  return ORDER.filter((provider) => wanted.has(provider));
}

export function passkeysOn(env: Env = process.env): boolean {
  return env.CC_PASSKEYS === "on";
}

/** "apple" -> "apple" if it is switched on, otherwise null. */
export function enabledProvider(name: string | null, env: Env = process.env): Provider | null {
  return signInProviders(env).find((provider) => provider === name) ?? null;
}

/**
 * What went wrong, if Supabase says something did, as the sign-in page's
 * ?error= value: "no-account" when the Apple or Google email has no
 * account here, "cancelled" when the person backed out, else "provider".
 */
export function callbackError(params: URLSearchParams): "no-account" | "cancelled" | "provider" | null {
  const error = params.get("error");
  const code = params.get("error_code") ?? "";
  const description = params.get("error_description") ?? "";
  if (!error && !code) return null;
  if (code === "signup_disabled" || /sign ?ups? not allowed/i.test(description)) return "no-account";
  if (/cancel/i.test(`${error} ${code} ${description}`)) return "cancelled";
  return "provider";
}

/** Whether this request carries the one-time secret Supabase keeps while Apple or Google sign-in is under way. */
export function hasCodeVerifier(cookieNames: string[]): boolean {
  return cookieNames.some((name) => /^sb-[a-z0-9]+-auth-token(?:-flow-[0-9a-f]+)?-code-verifier$/i.test(name));
}
