import { getCreator } from "@/lib/creators";
import { isFounder } from "@/lib/founder";
import { handle } from "@/lib/http";
import { creatorMetrics, getLearning } from "@/lib/learning";

type Context = { params: Promise<{ creatorId: string }> };

/** Everything learned about one creator and recent feedback, plus the metrics for the founder only. */
export const GET = handle(async (_request: Request, { params }: Context) => {
  const { creatorId } = await params;
  const creator = await getCreator(creatorId);
  const learning = await getLearning(creatorId);
  return Response.json({
    creator,
    preferences: learning.preferences,
    events: learning.events.slice(-200).reverse(),
    metrics: (await isFounder()) ? await creatorMetrics(creatorId) : null,
  });
});
