import { connection } from "next/server";
import { clearActivity, serverSupabase } from "@/lib/auth";
import { handle } from "@/lib/http";
import { isHosted } from "@/lib/storage";

/** Ends the session on this browser and with Supabase, so the old cookie stops working. */
export const POST = handle(
  async () => {
    await connection();
    if (isHosted()) {
      const supabase = await serverSupabase();
      await supabase.auth.signOut({ scope: "local" });
      await clearActivity();
    }
    return Response.json({ signedOut: true });
  },
  { signedOut: true },
);
