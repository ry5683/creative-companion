import { getCreator } from "@/lib/creators";
import { handle, readJson } from "@/lib/http";
import { editTalkNotes, learnFromTalk } from "@/lib/talkVoice";

/** AI calls can take a minute or more (and one retry); hosts stop functions sooner by default. */
export const maxDuration = 300;

type Context = { params: Promise<{ creatorId: string }> };

/** Learn how you talk from your Talk to me answers (lib/talkVoice). */
export const POST = handle(async (_request: Request, { params }: Context) => {
  const { creatorId } = await params;
  await getCreator(creatorId);
  return Response.json({ talk: await learnFromTalk(creatorId) });
});

/** Your own edit of the notes ({ notes }). Empty notes remove them. */
export const PATCH = handle(async (request: Request, { params }: Context) => {
  const { creatorId } = await params;
  await getCreator(creatorId);
  const body = await readJson(request);
  return Response.json({ talk: await editTalkNotes(creatorId, body.notes) });
});
