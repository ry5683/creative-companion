import { connection } from "next/server";
import { bearerToken, plainSupabase } from "@/lib/auth";
import { handle, readJson } from "@/lib/http";
import { isHosted } from "@/lib/storage";

/**
 * Ends the plugin's login on the server, so its tokens stop working even if
 * a copy was kept. Always answers "signed out": the plugin forgets its login
 * either way.
 */
export const POST = handle(
  async (request: Request) => {
    await connection();
    const accessToken = bearerToken(request);
    const refreshToken = (await readJson(request)).refreshToken;
    if (isHosted() && accessToken && typeof refreshToken === "string") {
      const supabase = plainSupabase();
      const { error } = await supabase.auth.setSession({ access_token: accessToken, refresh_token: refreshToken });
      if (!error) await supabase.auth.signOut({ scope: "local" });
    }
    return Response.json({ signedOut: true });
  },
  { signedOut: true },
);
