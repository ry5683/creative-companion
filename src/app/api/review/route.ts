import { badRequest } from "@/lib/errors";
import { checkBodySize, handle, readJson } from "@/lib/http";
import { isReviewPost, isReviewToken } from "@/lib/review";
import { answerReview, leaveKindWords } from "@/lib/reviewServer";

/**
 * A client's answer to one post on a review link (/approve), or, once
 * every post is approved, their kind words (`post: "words"`, with `text`
 * and `share`). Signed out: the link's token is the only permission, and
 * each link takes a limited number of answers (lib/reviewServer.ts).
 */
export const POST = handle(
  async (request: Request) => {
    checkBodySize(request, 8 * 1024, "That's too much to send.");
    const body = await readJson(request);
    if (!isReviewToken(body.token)) throw badRequest("This review link isn't complete. Open it again from the message you got.");
    if (body.post === "words") {
      const opened = await leaveKindWords(body.token, {
        text: typeof body.text === "string" ? body.text : "",
        name: typeof body.name === "string" ? body.name : "",
        share: body.share === true,
      });
      return Response.json(opened, { headers: { "Cache-Control": "no-store" } });
    }
    if (!isReviewPost(body.post)) throw badRequest("Pick a post to answer.");
    if (body.verdict !== "approve" && body.verdict !== "changes") throw badRequest("Approve it, or say what to change.");
    const opened = await answerReview(body.token, {
      post: body.post,
      verdict: body.verdict,
      comment: typeof body.comment === "string" ? body.comment : "",
      name: typeof body.name === "string" ? body.name : "",
    });
    return Response.json(opened, { headers: { "Cache-Control": "no-store" } });
  },
  { signedOut: true },
);
