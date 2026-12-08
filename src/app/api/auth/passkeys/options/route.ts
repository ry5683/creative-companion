import { connection } from "next/server";
import { handle } from "@/lib/http";
import { passkeyError, passkeySupabase } from "@/lib/passkeyServer";

/** Step 1 of adding a passkey in Settings (signed in): a challenge for the device to make a new passkey with. Step 2 is POST ../ */
export const POST = handle(async () => {
  await connection();
  const supabase = await passkeySupabase();
  const { data, error } = await supabase.auth.passkey.startRegistration();
  if (error || !data) throw passkeyError(error ?? {}, "add");
  return Response.json({ challengeId: data.challenge_id, options: data.options });
});
