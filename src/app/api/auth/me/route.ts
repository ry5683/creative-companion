import { connection } from "next/server";
import { checkActivity, currentUser, serverSupabase } from "@/lib/auth";
import { handle } from "@/lib/http";
import { isHosted } from "@/lib/storage";
import { recordActive, recordAppEvent } from "@/lib/analytics";
import { isFounderEmail } from "@/lib/founder";

/** Who is signed in, for the account bar. Locally there are no accounts. */
export const GET = handle(
  async (request: Request) => {
    await connection();
    if (!isHosted()) {
      await recordAppEvent("active");
      // Locally there are no accounts: whoever runs it is the founder (lib/founder.ts).
      return Response.json({ hosted: false, founder: true });
    }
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
    // Counted once a day per person for "returning users". Outside handle()'s storage, so it is recorded here directly.
    await recordActive(supabase, user.id);
    // founder only decides whether the menu shows Admin; the board itself checks again on the server and in the database.
    return Response.json({ hosted: true, email: user.email ?? null, founder: isFounderEmail(user.email, process.env.CC_FOUNDER_EMAIL) });
  },
  { signedOut: true },
);
