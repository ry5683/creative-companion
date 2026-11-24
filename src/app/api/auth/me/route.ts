import { connection } from "next/server";
import { currentUser } from "@/lib/auth";
import { handle } from "@/lib/http";
import { isHosted } from "@/lib/storage";

/** Who is signed in, for the account bar. Locally there are no accounts. */
export const GET = handle(
  async () => {
    await connection();
    if (!isHosted()) return Response.json({ hosted: false });
    const user = await currentUser();
    return Response.json({ hosted: true, email: user?.email ?? null });
  },
  { signedOut: true },
);
