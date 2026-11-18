import { getCreator } from "@/lib/creators";
import { handle } from "@/lib/http";
import { creatorMetrics, getLearning } from "@/lib/learning";

type Context = { params: Promise<{ creatorId: string }> };

/** Everything learned about one creator, recent feedback, and the metrics. */
export const GET = handle(async (_request: Request, { params }: Context) => {
  const { creatorId } = await params;
  const creator = await getCreator(creatorId);
  const learning = await getLearning(creatorId);
  return Response.json({
    creator,
    preferences: learning.preferences,
    events: learning.events.slice(-200).reverse(),
    metrics: await creatorMetrics(creatorId),
  });
});
