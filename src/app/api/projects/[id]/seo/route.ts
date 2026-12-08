import { requireFeature } from "@/lib/billing/plan";
import { handle } from "@/lib/http";
import { quietOnSample } from "@/lib/sampleShoot";
import { writeSeo } from "@/lib/seoServer";

/** An AI call: room for a slow reply on the host (see tests/hosted.test.ts). */
export const maxDuration = 300;

type Context = { params: Promise<{ id: string }> };

/** Writes (or writes again) the blog post's SEO pack: search title, description, web address, search phrase, photo descriptions. */
export const POST = handle(async (_request: Request, { params }: Context) => {
  const { id } = await params;
  const sample = await quietOnSample(id);
  if (sample) return Response.json({ project: sample });
  await requireFeature("allOutputs");
  return Response.json({ project: await writeSeo(id) });
});
