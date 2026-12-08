import { requireFeature } from "@/lib/billing/plan";
import { handle } from "@/lib/http";
import { makeReviewLink, reviewStatus, stopReviewLinks } from "@/lib/reviewServer";
import { refuseOnSample } from "@/lib/sampleShoot";

type Context = { params: Promise<{ id: string }> };

/** The shoot's client review: the current link, if any, and the client's answers. */
export const GET = handle(async (_request: Request, { params }: Context) => {
  const { id } = await params;
  return Response.json(await reviewStatus(id), { headers: { "Cache-Control": "no-store" } });
});

/** Shares the shoot's posts for review (Studio). An earlier link to the same shoot stops working. */
export const POST = handle(async (_request: Request, { params }: Context) => {
  const { id } = await params;
  await refuseOnSample(id);
  await requireFeature("reviewLinks");
  return Response.json(await makeReviewLink(id));
});

/** Stops sharing: the link stops working. Answers already given stay on the shoot. */
export const DELETE = handle(async (_request: Request, { params }: Context) => {
  const { id } = await params;
  await stopReviewLinks(id);
  return Response.json({ ok: true });
});
