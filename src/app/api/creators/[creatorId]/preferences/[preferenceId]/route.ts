import { handle, readJson } from "@/lib/http";
import { editPreference, forgetPreference } from "@/lib/learning";

type Context = { params: Promise<{ creatorId: string; preferenceId: string }> };

/** Correct, confirm, retire or restore a learned preference. */
export const PATCH = handle(async (request: Request, { params }: Context) => {
  const { creatorId, preferenceId } = await params;
  return Response.json({ preference: await editPreference(creatorId, preferenceId, await readJson(request)) });
});

/** Forget a preference completely. */
export const DELETE = handle(async (_request: Request, { params }: Context) => {
  const { creatorId, preferenceId } = await params;
  await forgetPreference(creatorId, preferenceId);
  return Response.json({ ok: true });
});
