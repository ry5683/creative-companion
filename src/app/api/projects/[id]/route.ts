import { handle, readJson } from "@/lib/http";
import { deleteProjectCompletely } from "@/lib/deletion";
import { applyPatch } from "@/lib/service";
import { getProject } from "@/lib/store";

type Context = { params: Promise<{ id: string }> };

export const GET = handle(async (_request: Request, { params }: Context) => {
  const { id } = await params;
  return Response.json({ project: await getProject(id) });
});

export const PATCH = handle(async (request: Request, { params }: Context) => {
  const { id } = await params;
  return Response.json({ project: await applyPatch(id, await readJson(request)) });
});

/** Deletes the wedding, its photos, and everything learned from it. */
export const DELETE = handle(async (_request: Request, { params }: Context) => {
  const { id } = await params;
  await deleteProjectCompletely(id);
  return Response.json({ ok: true });
});
