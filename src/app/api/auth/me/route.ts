import { connection } from "next/server";
import { checkActivity, currentUser, serverSupabase } from "@/lib/auth";
import { handle } from "@/lib/http";
import { isHosted } from "@/lib/storage";

/** Who is signed in, for the account bar. Locally there are no accounts. */
export const GET = handle(
  async (request: Request) => {
    await connection();
    if (!isHosted()) return Response.json({ hosted: false });
    const supabase = await serverSupabase();
    const user = await currentUser(supabase);
    if (!user) return Response.json({ hosted: true, email: null });
    try {
      await checkActivity(supabase, request);
    } catch {
      // Signed out for being idle. Pages that need the account send the
      // person to sign in; this one only answers "nobody", so pages that
      // work signed out (the post kit, privacy) stay put.
      return Response.json({ hosted: true, email: null });
    }
    return Response.json({ hosted: true, email: user.email ?? null });
  },
  { signedOut: true },
);
