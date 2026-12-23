import { timingSafeEqual } from "node:crypto";
import { createClient } from "@supabase/supabase-js";
import type { SupabaseClient } from "@supabase/supabase-js";
import { rateLimiter } from "./email";

/**
 * Apple's App Review signs in with an account we give them, but they can't
 * read its sign-in emails. While CC_REVIEW_EMAIL and CC_REVIEW_CODE are set
 * on Vercel, that one address may type that one fixed code instead of the
 * emailed one (docs/ios-app.md). Every other address works as always.
 * Remove both once the app is approved. Needs SUPABASE_SECRET_KEY. Server only.
 */

function reviewAccount(): { email: string; code: string } | null {
  const email = process.env.CC_REVIEW_EMAIL?.trim().toLowerCase();
  const code = process.env.CC_REVIEW_CODE?.trim();
  // A fixed code must be long enough not to be guessed within Supabase's limits: 8 to 10 digits.
  if (!email || !code || !/^\d{8,10}$/.test(code) || !process.env.SUPABASE_SECRET_KEY?.trim()) return null;
  return { email, code };
}

/**
 * The fixed code never expires and is checked here, before Supabase's own
 * limit on wrong codes, so tries for the review address are counted here:
 * ten in ten minutes on each running copy of the server.
 */
const tries = rateLimiter(10, 10 * 60 * 1000);

/** True when this is the review account and its fixed code. Past the limit even the right code is refused. */
export function isReviewSignIn(email: string, code: string): boolean {
  const account = reviewAccount();
  if (!account || email !== account.email || !tries(email) || code.length !== account.code.length) return false;
  return timingSafeEqual(Buffer.from(code), Buffer.from(account.code));
}

/** Signs the review account in on `supabase` (the request's cookie client), with a link made on the server and never sent. */
export async function signInForReview(email: string, supabase: SupabaseClient): Promise<boolean> {
  const admin = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL ?? "", process.env.SUPABASE_SECRET_KEY?.trim() ?? "", {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  });
  const link = await admin.auth.admin.generateLink({ type: "magiclink", email });
  const tokenHash = link.data?.properties?.hashed_token;
  if (link.error || !tokenHash) return false;
  const { error } = await supabase.auth.verifyOtp({ token_hash: tokenHash, type: "magiclink" });
  return !error;
}
