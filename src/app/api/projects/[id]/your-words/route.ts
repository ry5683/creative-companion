import { handle, readJson } from "@/lib/http";
import { inYourWords, putBackYourWords } from "@/lib/yourWords";

/** Three rewrites, one after another, each can take a minute; hosts stop functions sooner by default. */
export const maxDuration = 300;

type Context = { params: Promise<{ id: string }> };

/**
 * "How would you say it?" (setup on Home): {words, how: "said"|"typed"}
 * rewrites the post, blog and Reel in your words; {putBack: true} puts all
 * three back. See lib/yourWords.ts.
 */
export const POST = handle(async (request: Request, { params }: Context) => {
  const { id } = await params;
  const body = await readJson(request);
  if (body.putBack === true) return Response.json({ project: await putBackYourWords(id) });
  return Response.json({ project: await inYourWords(id, body.words, body.how) });
});
