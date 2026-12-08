import { after } from "next/server";
import { AppError } from "@/lib/errors";
import { handle } from "@/lib/http";
import { readPostsInBackground } from "@/lib/pastWork";
import { CONNECT_COOKIE, finishConnect } from "@/lib/social/publishServer";

type Context = { params: Promise<{ platform: string }> };

/** Reads one cookie from the request. */
function cookie(request: Request, name: string): string | undefined {
  for (const part of (request.headers.get("cookie") ?? "").split(";")) {
    const [key, ...rest] = part.trim().split("=");
    if (key === name) return rest.join("=");
  }
  return undefined;
}

/**
 * Where a platform sends the person back after they say yes (or no) on its
 * sign-in page. That visit comes from the platform's site, so this route
 * accepts it (navigation) and instead checks the sign-in's state against
 * the sealed cookie set when they left. Always ends on Settings. Once
 * connected, the account's latest posts are read in the background.
 */
export const GET = handle(
  async (request: Request, { params }: Context) => {
    const { platform } = await params;
    const url = new URL(request.url);
    const back = new URL("/settings", request.url);
    back.hash = "accounts";
    try {
      const name = await finishConnect(platform, url.searchParams, cookie(request, CONNECT_COOKIE), request.url);
      back.searchParams.set("connected", platform);
      back.searchParams.set("as", name.slice(0, 80));
      // Learn how they write from their latest posts, without holding up the way back.
      after(() => readPostsInBackground(platform));
    } catch (error) {
      back.searchParams.set("connect_error", error instanceof AppError ? error.message : "That didn't connect. Please try again.");
      if (!(error instanceof AppError)) console.error(`[social] connecting ${platform} failed: ${(error as Error).message?.slice(0, 200)}`);
    }
    return new Response(null, {
      status: 303,
      headers: {
        Location: back.toString(),
        "Set-Cookie": `${CONNECT_COOKIE}=; Path=/api/social/callback; Max-Age=0; HttpOnly; SameSite=Lax`,
        "Cache-Control": "no-store",
      },
    });
  },
  { navigation: true },
);
