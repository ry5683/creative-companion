import { handle, readJson } from "@/lib/http";
import { answerQuestion, dismissQuestion } from "@/lib/questions";
import { refuseOnSample } from "@/lib/sampleShoot";

type Context = { params: Promise<{ id: string; questionId: string }> };

/** Answer a question (the answer becomes a confirmed detail) or skip it. */
export const PATCH = handle(async (request: Request, { params }: Context) => {
  const { id, questionId } = await params;
  await refuseOnSample(id);
  const body = await readJson(request);
  if (body.dismiss === true) return Response.json({ project: await dismissQuestion(id, questionId) });
  const answer = typeof body.answer === "string" ? body.answer : "";
  return Response.json({ project: await answerQuestion(id, questionId, answer, body.source === "voice" ? "voice" : "manual") });
});
