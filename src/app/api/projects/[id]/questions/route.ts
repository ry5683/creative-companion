import { handle } from "@/lib/http";
import { askCompanionQuestion } from "@/lib/questions";

type Context = { params: Promise<{ id: string }> };

/** Asks one new question about one photo. */
export const POST = handle(async (_request: Request, { params }: Context) => {
  const { id } = await params;
  return Response.json({ project: await askCompanionQuestion(id) });
});
