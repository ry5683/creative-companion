import { creatorOf, getCreator } from "@/lib/creators";
import { handle } from "@/lib/http";
import { getLearning } from "@/lib/learning";
import { getProject } from "@/lib/store";

type Context = { params: Promise<{ id: string }> };

/** The project's creator and the preferences that could apply to it. */
export const GET = handle(async (_request: Request, { params }: Context) => {
  const { id } = await params;
  const project = await getProject(id);
  const creatorId = creatorOf(project);
  const learning = await getLearning(creatorId);
  return Response.json({
    creator: await getCreator(creatorId),
    preferences: learning.preferences.filter((p) => p.status !== "retired"),
  });
});
