import { handle, readJson } from "@/lib/http";
import { notQuite, putBack } from "@/lib/notQuite";
import { refuseOnSample } from "@/lib/sampleShoot";

/** A rewrite can take a minute or more (and one retry); hosts stop functions sooner by default. */
export const maxDuration = 300;

type Context = { params: Promise<{ id: string }> };

/**
 * "Not quite" on Home: {kind, choice} redoes only that piece (choice "own"
 * with {words} for your own words), and {kind, putBack: true} puts it back
 * as it was. See lib/notQuite.ts.
 */
export const POST = handle(async (request: Request, { params }: Context) => {
  const { id } = await params;
  await refuseOnSample(id);
  const body = await readJson(request);
  if (body.putBack === true) return Response.json({ project: await putBack(id, body.kind) });
  return Response.json({ project: await notQuite(id, body.kind, body.choice, body.words) });
});
