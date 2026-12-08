import { handle, readJson } from "@/lib/http";
import { createSampleShoot, deleteSampleShoots } from "@/lib/sampleShoot";

/**
 * The guided tour's sample shoot (lib/sampleShoot.ts). POST makes it, with
 * its photos and posts already written (`{ make }`: what New shoot had
 * picked); DELETE removes the sample ?id= (or every sample shoot without
 * one). Never counted against the plan, and never the AI.
 */
export const POST = handle(async (request: Request) => {
  const body = await readJson(request).catch(() => ({}) as Record<string, unknown>);
  return Response.json({ project: await createSampleShoot({ make: body.make }) }, { status: 201 });
});

export const DELETE = handle(async (request: Request) => {
  const id = new URL(request.url).searchParams.get("id") ?? undefined;
  return Response.json({ deleted: await deleteSampleShoots(id) });
});
