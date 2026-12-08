import { handle } from "@/lib/http";
import { suggestDetails } from "@/lib/suggestDetails";
import { quietOnSample } from "@/lib/sampleShoot";

/** An AI call: room for a slow reply on the host (see tests/hosted.test.ts). */
export const maxDuration = 300;

type Context = { params: Promise<{ id: string }> };

/** Finds basic facts in the notes to offer for one-tap confirming. No AI call when the notes haven't changed. */
export const POST = handle(async (_request: Request, { params }: Context) => {
  const { id } = await params;
  const sample = await quietOnSample(id);
  if (sample) return Response.json({ project: sample });
  return Response.json({ project: await suggestDetails(id) });
});
