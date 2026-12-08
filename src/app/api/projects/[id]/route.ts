import { requireFeature } from "@/lib/billing/plan";
import { handle, readJson } from "@/lib/http";
import { deleteProjectCompletely } from "@/lib/deletion";
import { applyPatch } from "@/lib/service";
import { getProject } from "@/lib/store";

type Context = { params: Promise<{ id: string }> };

/** One shoot, with its photos, notes, details and drafts. */
export const GET = handle(async (_request: Request, { params }: Context) => {
  const { id } = await params;
  return Response.json({ project: await getProject(id) });
});

/** Saves edits to a shoot (name, details, notes, vendor credits, draft text, approvals). See applyPatch in lib/service.ts. */
export const PATCH = handle(async (request: Request, { params }: Context) => {
  const { id } = await params;
  const patch = await readJson(request);
  if (patch.credits !== undefined) await requireFeature("credits");
  return Response.json({ project: await applyPatch(id, patch) });
});

/** Deletes the shoot, its photos, and everything learned from it. */
export const DELETE = handle(async (_request: Request, { params }: Context) => {
  const { id } = await params;
  await deleteProjectCompletely(id);
  return Response.json({ ok: true });
});
