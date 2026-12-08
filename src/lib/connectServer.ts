import { createClient } from "@supabase/supabase-js";
import { plainSupabase } from "./auth";
import { hashConnectCode, makeConnectCode, normalizeConnectCode, type ConnectApp } from "./connectCodes";
import { isMissingFromDatabase, logMissingMigration } from "./dbErrors";
import { AppError } from "./errors";
import { toLogin, type PluginLogin } from "./pluginAuth";
import { publicKey } from "./publicLimits";
import { isHosted } from "./storage";
import type { SupabaseStorage } from "./supabaseStorage";

/**
 * Connect codes on the server (see ./connectCodes and
 * supabase/migrations/20261214000000_connect_codes.sql).
 *
 * Making a login for the plugin without an email needs Supabase's secret
 * key: it is the only way to start a new sign-in for someone who is not in
 * front of an inbox. The key is read in this file and nowhere else, and is
 * used for one thing only: after a code has been used up in the database,
 * it makes a one-time sign-in link for that code's owner (never emailed),
 * which is traded straight away for the plugin's login. Everything else,
 * the plugin's requests included, still runs as the person, under
 * row-level security. Without the key, Settings says to sign in from the
 * plugin with an email code instead, as before.
 */

const MIGRATION = "20261214000000_connect_codes.sql";

export const CONNECT_OFF = new AppError(
  503,
  "CONNECT_UNAVAILABLE",
  "Connecting from here isn't switched on yet. In the plugin, choose Sign in and use your email instead.",
);

const CODE_WRONG = new AppError(
  400,
  "CONNECT_CODE_INVALID",
  "That code is wrong, used, or more than 10 minutes old. Make a new one in Creative Companion: Settings > Export from > Connect.",
);

function secretKey(): string | null {
  return process.env.SUPABASE_SECRET_KEY?.trim() || null;
}

/** True when the app can hand out connect codes: hosted, with both server keys set. */
export function connectConfigured(): boolean {
  return isHosted() && Boolean(secretKey()) && Boolean(publicKey());
}

function setupProblem(what: string, error: { code?: string | null; message: string }): AppError {
  if (isMissingFromDatabase(error)) logMissingMigration(what, MIGRATION);
  else console.error(`[connect] ${what} failed: ${error.code ?? ""} ${error.message.slice(0, 200)}`);
  return CONNECT_OFF;
}

/** A new code for the signed-in person. Their earlier unused code stops working. */
export async function startConnectCode(storage: SupabaseStorage): Promise<{ code: string; expiresAt: string }> {
  if (!connectConfigured()) throw CONNECT_OFF;
  const code = makeConnectCode();
  const { data, error } = await storage.db.rpc("start_connect_code", { p_hash: hashConnectCode(normalizeConnectCode(code)!) });
  if (error) throw setupProblem("start_connect_code", error);
  return { code, expiresAt: new Date(String(data)).toISOString() };
}

export type ConnectState = { state: "waiting" } | { state: "used"; app: ConnectApp | null } | { state: "expired" };

/** Whether the signed-in person's code has been used yet, so Settings can say "Connected". */
export async function connectCodeState(storage: SupabaseStorage, input: unknown): Promise<ConnectState> {
  const bare = normalizeConnectCode(input);
  if (!bare) return { state: "expired" };
  const { data, error } = await storage.db
    .from("connect_codes")
    .select("expires_at, used_at, used_by")
    .eq("code_hash", hashConnectCode(bare))
    .eq("user_id", storage.userId)
    .maybeSingle();
  if (error) throw setupProblem("connect_codes", error);
  const row = data as { expires_at: string; used_at: string | null; used_by: string | null } | null;
  if (!row) return { state: "expired" };
  if (row.used_at) return { state: "used", app: row.used_by === "lightroom" || row.used_by === "resolve" ? row.used_by : null };
  return Date.parse(row.expires_at) > Date.now() ? { state: "waiting" } : { state: "expired" };
}

/**
 * Trades a code for a login for the plugin or script. The code is used up
 * first, in one step in the database, so two tries with the same code can
 * never both succeed.
 */
export async function redeemConnectCode(input: unknown, app: ConnectApp): Promise<PluginLogin> {
  const bare = normalizeConnectCode(input);
  if (!bare) throw CODE_WRONG;
  const secret = secretKey();
  const key = publicKey();
  if (!isHosted() || !secret || !key) throw CONNECT_OFF;

  const { data, error } = await plainSupabase().rpc("redeem_connect_code", { p_key: key, p_hash: hashConnectCode(bare), p_app: app });
  if (error) throw setupProblem("redeem_connect_code", error);
  const email = (Array.isArray(data) ? data[0] : data)?.email;
  if (typeof email !== "string" || !email) throw CODE_WRONG;

  const admin = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL ?? "", secret, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  });
  // A sign-in link for this person, made but never sent anywhere.
  const link = await admin.auth.admin.generateLink({ type: "magiclink", email });
  const tokenHash = link.data?.properties?.hashed_token;
  if (link.error || !tokenHash) {
    console.error(`[connect] generateLink failed: ${link.error?.status ?? ""} ${link.error?.message.slice(0, 200) ?? "no token"}`);
    throw new AppError(503, "CONNECT_FAILED", "Couldn't connect just now. Make a new code in Creative Companion and try again.");
  }
  const { data: signedIn, error: verifyError } = await plainSupabase().auth.verifyOtp({ token_hash: tokenHash, type: "magiclink" });
  if (verifyError || !signedIn.session) {
    console.error(`[connect] verifyOtp failed: ${verifyError?.status ?? ""} ${verifyError?.message.slice(0, 200) ?? "no session"}`);
    throw new AppError(503, "CONNECT_FAILED", "Couldn't connect just now. Make a new code in Creative Companion and try again.");
  }
  return toLogin(signedIn.session);
}
