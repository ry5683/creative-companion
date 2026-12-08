import { handle, readJson } from "@/lib/http";
import { answerTone, offerTones } from "@/lib/tones";
import { quietOnSample, refuseOnSample } from "@/lib/sampleShoot";

type Context = { params: Promise<{ id: string }> };

/** The tones he offers on this shoot (at most two, one per open draft). */
export const GET = handle(async (_request: Request, { params }: Context) => {
  const { id } = await params;
  // The sample shoot offers no tones: trying one would ask the AI.
  if (await quietOnSample(id)) return Response.json({ offers: [] });
  return Response.json({ offers: await offerTones(id) });
});

/** Yes or Not now to a tone. Yes doesn't rewrite anything by itself: the page asks for the revision. */
export const POST = handle(async (request: Request, { params }: Context) => {
  const { id } = await params;
  await refuseOnSample(id);
  const body = await readJson(request);
  return Response.json(await answerTone(id, body.tone, body.kind, body.answer));
});
