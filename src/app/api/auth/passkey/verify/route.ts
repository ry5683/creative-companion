import { connection } from "next/server";
import { markActive } from "@/lib/auth";
import { handle, readJson } from "@/lib/http";
import { passkeyError, passkeySupabase, readCeremony } from "@/lib/passkeyServer";

/**
 * Step 2 of "Sign in with a passkey": Supabase checks the device's signed
 * answer to the challenge from ../options, and on success the session is
 * set as cookies here, the same way the email code does.
 */
export const POST = handle(
  async (request: Request) => {
    await connection();
    const supabase = await passkeySupabase();
    const { challengeId, credential } = readCeremony(await readJson(request));
    const { data, error } = await supabase.auth.passkey.verifyAuthentication({
      challengeId,
      credential: credential as never,
    });
    if (error || !data?.session) throw passkeyError(error ?? {}, "sign-in");
    // A fresh sign-in starts the idle clock afresh (see lib/idle).
    await markActive();
    return Response.json({ signedIn: true });
  },
  { signedOut: true },
);
