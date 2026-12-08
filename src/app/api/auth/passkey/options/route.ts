import { connection } from "next/server";
import { handle } from "@/lib/http";
import { passkeyError, passkeySupabase } from "@/lib/passkeyServer";

/**
 * Step 1 of "Sign in with a passkey": a fresh challenge from Supabase for
 * the device to sign. It names no account: the device offers whichever
 * passkeys it holds for this website. Step 2 is ../verify.
 */
export const POST = handle(
  async () => {
    await connection();
    const supabase = await passkeySupabase();
    const { data, error } = await supabase.auth.passkey.startAuthentication();
    if (error || !data) throw passkeyError(error ?? {}, "sign-in");
    return Response.json({ challengeId: data.challenge_id, options: data.options });
  },
  { signedOut: true },
);
