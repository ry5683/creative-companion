import { badRequest } from "@/lib/errors";
import { getCreator } from "@/lib/creators";
import { handle, readJson } from "@/lib/http";
import { forgetSaid, setTone, teachVoice, voiceState } from "@/lib/tones";

type Context = { params: Promise<{ creatorId: string }> };

/** How you sound (what you've taught him) and where each tone stands. */
export const GET = handle(async (_request: Request, { params }: Context) => {
  const { creatorId } = await params;
  await getCreator(creatorId);
  return Response.json(await voiceState(creatorId));
});

/** Teach me: something you said or typed. Rules in it ("never use X") settle at once. */
export const POST = handle(async (request: Request, { params }: Context) => {
  const { creatorId } = await params;
  await getCreator(creatorId);
  const body = await readJson(request);
  return Response.json(await teachVoice(creatorId, body.text, body.how, body.question));
});

/** A tone: offer it again, or never. */
export const PATCH = handle(async (request: Request, { params }: Context) => {
  const { creatorId } = await params;
  await getCreator(creatorId);
  const body = await readJson(request);
  return Response.json({ tones: await setTone(creatorId, body.tone, body.action) });
});

/** Forget one thing you taught him (?said=id). */
export const DELETE = handle(async (request: Request, { params }: Context) => {
  const { creatorId } = await params;
  await getCreator(creatorId);
  const id = new URL(request.url).searchParams.get("said");
  if (!id) throw badRequest("Say which one to forget.");
  await forgetSaid(creatorId, id);
  return Response.json({ ok: true });
});
