import { creatorParam } from "@/lib/creatorParam";
import { badRequest } from "@/lib/errors";
import { handle, readJson } from "@/lib/http";
import {
  addSamples,
  answerQuestion,
  correctSample,
  finishQuickStart,
  getQuickStart,
  openQuickStart,
  shouldOffer,
  skipQuickStart,
  writeSample,
} from "@/lib/quickStart";

/** The first five minutes (see lib/quickStart): whether to offer it, and where the person is in it. */
export const GET = handle(async (request: Request) => {
  const creatorId = creatorParam(request);
  return Response.json({ offer: await shouldOffer(creatorId), state: await getQuickStart(creatorId) });
});

/** One step of the quick start, named by `action`. */
export const POST = handle(async (request: Request) => {
  const creatorId = creatorParam(request);
  const body = await readJson(request);
  switch (body.action) {
    case "open":
      return Response.json({ state: await openQuickStart(creatorId) });
    case "samples":
      return Response.json(await addSamples(creatorId, body.samples));
    case "answer":
      return Response.json({ habit: await answerQuestion(creatorId, body.question, body.answer) });
    case "sample":
      return Response.json(await writeSample(creatorId));
    case "correct":
      return Response.json(await correctSample(creatorId, body.text));
    case "finish":
      return Response.json({ state: await finishQuickStart(creatorId, body.rating) });
    case "skip":
      return Response.json({ state: await skipQuickStart(creatorId) });
    default:
      throw badRequest("Unknown step.");
  }
});
