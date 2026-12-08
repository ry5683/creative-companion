import { handle } from "@/lib/http";
import { askCompanionQuestion } from "@/lib/questions";
import { quietOnSample } from "@/lib/sampleShoot";

/** AI calls can take a minute or more (and one retry); hosts stop functions sooner by default. */
export const maxDuration = 300;

type Context = { params: Promise<{ id: string }> };

/** Asks one new question about one photo. */
export const POST = handle(async (_request: Request, { params }: Context) => {
  const { id } = await params;
  const sample = await quietOnSample(id);
  if (sample) return Response.json({ project: sample });
  return Response.json({ project: await askCompanionQuestion(id) });
});
