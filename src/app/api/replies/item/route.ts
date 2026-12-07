import { badRequest } from "@/lib/errors";
import { handle, readJson } from "@/lib/http";
import { redraft, sendReply, setSkipped } from "@/lib/social/repliesServer";

const noStore = { headers: { "Cache-Control": "no-store" } };

/**
 * One comment or message: send the reply, put it aside (or back), or write
 * the draft again. The key goes in the body because it holds a ":".
 */
export const POST = handle(async (request: Request) => {
  const { key, action, text, hint } = await readJson(request);
  switch (action) {
    case "send":
      return Response.json(await sendReply(key, text), noStore);
    case "skip":
    case "unskip":
      return Response.json(await setSkipped(key, action === "skip"), noStore);
    case "redraft":
      return Response.json(await redraft(key, hint), noStore);
    default:
      throw badRequest("Send, skip, unskip or redraft.");
  }
});
