import { handle, readJson } from "@/lib/http";
import { applyPatch } from "@/lib/service";
import { deleteProject, getProject } from "@/lib/store";

type Context = { params: Promise<{ id: string }> };

export const GET = handle(async (_request: Request, { params }: Context) => {
  const { id } = await params;
  return Response.json({ project: await getProject(id) });
});

export const PATCH = handle(async (request: Request, { params }: Context) => {
  const { id } = await params;
  return Response.json({ project: await applyPatch(id, await readJson(request)) });
});

export const DELETE = handle(async (_request: Request, { params }: Context) => {
  const { id } = await params;
  await deleteProject(id);
  return Response.json({ ok: true });
});
