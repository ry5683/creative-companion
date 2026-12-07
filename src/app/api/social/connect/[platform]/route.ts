import { AppError } from "@/lib/errors";
import { handle } from "@/lib/http";
import { CONNECT_COOKIE, startConnect } from "@/lib/social/publishServer";

type Context = { params: Promise<{ platform: string }> };

/**
 * Sends the person to a platform's own sign-in page to connect their
 * account. Opened as a page (Settings, Connected accounts), so a refusal
 * goes back to Settings with the reason rather than showing raw JSON.
 */
export const GET = handle(async (request: Request, { params }: Context) => {
  const { platform } = await params;
  try {
    const { url, cookie } = await startConnect(platform, request.url);
    const secure = new URL(request.url).protocol === "https:" ? "; Secure" : "";
    return new Response(null, {
      status: 303,
      headers: {
        Location: url,
        "Set-Cookie": `${CONNECT_COOKIE}=${cookie}; Path=/api/social/callback; Max-Age=900; HttpOnly; SameSite=Lax${secure}`,
        "Cache-Control": "no-store",
      },
    });
  } catch (error) {
    if (!(error instanceof AppError)) throw error;
    const back = new URL("/settings", request.url);
    back.searchParams.set("connect_error", error.message);
    back.hash = "accounts";
    return Response.redirect(back, 303);
  }
});
