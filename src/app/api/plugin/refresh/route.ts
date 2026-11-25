import { connection } from "next/server";
import { plainSupabase, signInRequired } from "@/lib/auth";
import { AppError } from "@/lib/errors";
import { handle, readJson } from "@/lib/http";
import { toLogin } from "@/lib/pluginAuth";
import { isHosted } from "@/lib/storage";

/** Swaps the plugin's refresh token for a fresh login, as a browser does behind the scenes. */
export const POST = handle(
  async (request: Request) => {
    await connection();
    if (!isHosted()) throw new AppError(404, "NOT_FOUND", "Sign-in is only used by the hosted version.");
    const refreshToken = (await readJson(request)).refreshToken;
    if (typeof refreshToken !== "string" || refreshToken.length < 8 || refreshToken.length > 4096) throw signInRequired();
    const { data, error } = await plainSupabase().auth.refreshSession({ refresh_token: refreshToken });
    if (error || !data.session) throw signInRequired();
    return Response.json({ login: toLogin(data.session) });
  },
  { signedOut: true },
);
