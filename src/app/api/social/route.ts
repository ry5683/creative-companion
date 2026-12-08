import { after } from "next/server";
import { handle, readJson } from "@/lib/http";
import { readPostsInBackground } from "@/lib/pastWork";
import { accountViews, connectWithPassword, disconnect } from "@/lib/social/publishServer";

const noStore = { headers: { "Cache-Control": "no-store" } };

/** The person's connected accounts, and which platforms can be connected on this app. */
export const GET = handle(async () => Response.json({ accounts: await accountViews() }, noStore));

/**
 * Connects an account that uses an app password (Bluesky). The password is
 * used once and not kept. Its latest posts are then read, after the answer
 * is sent, so drafts learn how the person writes (lib/pastWork.ts).
 */
export const POST = handle(async (request: Request) => {
  const body = await readJson(request);
  const accounts = await connectWithPassword(body.platform, body.handle, body.password);
  after(() => readPostsInBackground(body.platform));
  return Response.json({ accounts }, noStore);
});

/** Disconnects an account (?platform=). Posts waiting for it stay on the calendar until it's connected again. */
export const DELETE = handle(async (request: Request) => {
  const platform = new URL(request.url).searchParams.get("platform");
  return Response.json({ accounts: await disconnect(platform) }, noStore);
});
