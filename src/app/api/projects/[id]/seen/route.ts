import { handle } from "@/lib/http";
import { seeShoot } from "@/lib/newShoot";
import { quietOnSample } from "@/lib/sampleShoot";

/** An AI call: room for a slow reply on the host (see tests/hosted.test.ts). */
export const maxDuration = 300;

type Context = { params: Promise<{ id: string }> };

/** Notes what is in each photo not looked at yet, for the companion. No AI call when there's none. */
export const POST = handle(async (_request: Request, { params }: Context) => {
  const { id } = await params;
  const sample = await quietOnSample(id);
  if (sample) return Response.json({ project: sample });
  return Response.json({ project: await seeShoot(id) });
});
