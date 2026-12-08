/**
 * The signed-out ways to ask to get in, and the tester request. Server only.
 *
 * - askForAccess: someone without an account asks (the sign-in page's form,
 *   or trying to sign in, or the early-access list). It lands in the
 *   founder's Requests list on the admin board, and the founder gets one
 *   email the first time each address asks.
 * - joinWithCode: someone enters an invite code with their email. A working
 *   code makes their account straight away and sends a sign-in link.
 * - Tester requests: a signed-in person asks to be a tester. Only the
 *   founder can say yes (the admin board).
 *
 * The database part is supabase/migrations/*_invites.sql. The server
 * proves itself there with CC_DEMO_KEY, and each visitor's tries are
 * limited by their daily code (lib/publicLimits), never their address.
 */

import { plainSupabase, serverSupabase } from "./auth";
import { isMissingFromDatabase, logMissingMigration } from "./dbErrors";
import { emailConfigured, emailFounder, rateLimiter } from "./email";
import { AppError } from "./errors";
import { letInConfigured, makeAccount, siteAddress } from "./letIn";
import { publicKey, visitorCode } from "./publicLimits";
import { getStorage, isHosted } from "./storage";
import { SupabaseStorage } from "./supabaseStorage";
import { sourceLabel, type MyTesterRequest, type RequestSource } from "./admin/invites";

const MIGRATION = "20261216000000_invites.sql";

export const ACCESS_LIMIT = new AppError(429, "ACCESS_LIMIT", "That's a lot of requests from here today. Please try again tomorrow.");
export const ACCESS_OFF = new AppError(503, "ACCESS_OFF", "Requests can't be sent just now. Please try again later.");
export const CODE_LIMIT = new AppError(429, "CODE_LIMIT", "That's too many tries for today. Please try again tomorrow, or ask for access instead.");
export const CODE_WRONG = new AppError(400, "CODE_WRONG", "That code doesn't work. Check it with whoever gave it to you, or ask for access instead.");

/** Locally there's no database: the same limits, counted in memory. */
const localAsks = rateLimiter(5, 24 * 60 * 60 * 1000);
const localCodes = rateLimiter(10, 24 * 60 * 60 * 1000);

function visitorOf(request: Request): string {
  return visitorCode(request, publicKey() ?? "no-key");
}

/**
 * Records that someone asked to get in, and emails the founder the first
 * time this address asks. The reply never says whether the address has an
 * account. Throws ACCESS_LIMIT or ACCESS_OFF.
 */
export async function askForAccess(request: Request, email: string, source: RequestSource, note: string | null = null): Promise<void> {
  const visitor = visitorOf(request);
  if (!isHosted()) {
    if (!localAsks(visitor)) throw ACCESS_LIMIT;
    console.info("[access] request received (local run: not stored)");
    return;
  }
  const key = publicKey();
  if (!key) throw ACCESS_OFF;
  const { data, error } = await plainSupabase().rpc("request_access", {
    p_key: key,
    p_visitor: visitor,
    p_email: email,
    p_source: source,
    p_note: note,
  });
  if (error) {
    if (error.message.includes("cc_access_limit")) throw ACCESS_LIMIT;
    if (isMissingFromDatabase(error)) logMissingMigration("Access requests", MIGRATION);
    else console.error(`[access] request_access failed: ${error.code ?? ""} ${error.message.slice(0, 200)}`);
    throw ACCESS_OFF;
  }
  if (data === true) await tellFounderAboutRequest(email, source, note, siteAddress(request));
}

/** The founder's heads-up about a new request. Never throws. */
async function tellFounderAboutRequest(email: string, source: RequestSource, note: string | null, site: string): Promise<void> {
  if (!emailConfigured()) return;
  const how = letInConfigured() ? "Approve it with one tap" : "See it";
  await emailFounder({
    subject: `New request to join: ${email}`,
    text:
      `${email} would like to join Creative Companion (${sourceLabel(source).toLowerCase()}).\n` +
      (note ? `\nThey wrote: ${note}\n` : "") +
      `\n${how} on the admin board: ${site}/admin#invites`,
  });
}

/**
 * The sign-in route calls this when Supabase refused an address that has
 * no account: it becomes a request, quietly. Never throws, so the sign-in
 * reply stays the same either way.
 */
export async function noteSignInAttempt(request: Request, email: string): Promise<void> {
  try {
    await askForAccess(request, email, "sign_in");
  } catch {
    // Over the limit or not set up: the person still sees the usual reply.
  }
}

/**
 * Lets someone in with an invite code: checks the code, makes the account,
 * and emails a sign-in link. Throws CODE_WRONG, CODE_LIMIT or a setup error.
 */
export async function joinWithCode(request: Request, code: string, email: string): Promise<void> {
  const visitor = visitorOf(request);
  if (!isHosted()) {
    if (!localCodes(visitor)) throw CODE_LIMIT;
    if (code !== "CC-SPRG-26QX") throw CODE_WRONG;
    console.info("[access] invite code used (local run: no account made)");
    return;
  }
  const key = publicKey();
  if (!key || !letInConfigured()) throw ACCESS_OFF;
  const { data, error } = await plainSupabase().rpc("redeem_invite_code", { p_key: key, p_visitor: visitor, p_code: code, p_email: email });
  if (error) {
    if (error.message.includes("cc_code_limit")) throw CODE_LIMIT;
    if (isMissingFromDatabase(error)) logMissingMigration("Invite codes", MIGRATION);
    else console.error(`[access] redeem_invite_code failed: ${error.code ?? ""} ${error.message.slice(0, 200)}`);
    throw ACCESS_OFF;
  }
  if (data !== true) throw CODE_WRONG;
  const made = await makeAccount(email);
  await sendSignInLink(email, siteAddress(request));
  if (made && emailConfigured()) {
    await emailFounder({
      subject: `${email} joined with code ${code}`,
      text: `${email} just joined Creative Companion with the invite code ${code}.\n\nSee them on the admin board: ${siteAddress(request)}/admin#people`,
    });
  }
}

/**
 * Emails a sign-in link to an address that has an account. False when
 * Supabase refused the address (no account). Throws on a real failure.
 */
export async function sendSignInLink(email: string, site: string): Promise<boolean> {
  const supabase = await serverSupabase();
  const { error } = await supabase.auth.signInWithOtp({
    email,
    options: { shouldCreateUser: false, emailRedirectTo: `${site}/auth/confirm` },
  });
  if (!error) return true;
  if (error.status === 429) {
    throw new AppError(429, "TOO_MANY_REQUESTS", "Too many sign-in emails. Wait a few minutes, then try again.");
  }
  // An address without an account is refused by Supabase.
  if (/signups? not allowed|not found|user not/i.test(error.message)) return false;
  // Logged by code only, without the address.
  console.error(`Sign-in email failed: ${error.status ?? ""} ${error.code ?? ""}`);
  throw new AppError(503, "SIGN_IN_UNAVAILABLE", "The sign-in email could not be sent. Please try again later.");
}

// ---- Tester requests (signed in) ---------------------------------------------------

/** Locally, the one person's request, until the server stops. */
let localTester: MyTesterRequest = "none";

function signedInDb() {
  const storage = getStorage();
  return storage instanceof SupabaseStorage ? storage.db : null;
}

const TESTER_OFF = new AppError(503, "TESTER_OFF", "Tester requests can't be sent just now. Please try again later.");

export async function myTesterRequest(): Promise<MyTesterRequest> {
  const db = signedInDb();
  if (!db) return localTester;
  const { data, error } = await db.rpc("my_tester_request");
  if (error) {
    if (isMissingFromDatabase(error)) logMissingMigration("Tester requests", MIGRATION);
    return "none";
  }
  return data as MyTesterRequest;
}

/** Asks to be a tester. Emails the founder the first time. Returns where the request stands. */
export async function askToBeTester(note: string | null, email: string | null, site: string): Promise<MyTesterRequest> {
  const db = signedInDb();
  if (!db) {
    if (localTester === "none") localTester = "waiting";
    return localTester;
  }
  const before = await myTesterRequest();
  const { data, error } = await db.rpc("request_tester", { p_note: note });
  if (error) {
    if (isMissingFromDatabase(error)) logMissingMigration("Tester requests", MIGRATION);
    else console.error(`[access] request_tester failed: ${error.code ?? ""}`);
    throw TESTER_OFF;
  }
  if (before === "none" && emailConfigured()) {
    await emailFounder({
      subject: `${email ?? "Someone"} would like to be a tester`,
      text:
        `${email ?? "A signed-in person"} asked to be a Creative Companion tester.\n` +
        (note ? `\nThey wrote: ${note}\n` : "") +
        `\nSay yes or no on the admin board: ${site}/admin#invites`,
      replyTo: email ?? undefined,
    });
  }
  return data as MyTesterRequest;
}
