import { learnFromEdits } from "@/lib/editLessons";
import { badRequest } from "@/lib/errors";
import { handle, readJson } from "@/lib/http";
import type { DraftKind } from "@/lib/types";
import { quietOnSample } from "@/lib/sampleShoot";

/** An AI call: room for a slow reply on the host (see tests/hosted.test.ts). */
export const maxDuration = 300;

type Context = { params: Promise<{ id: string }> };

const KINDS: DraftKind[] = ["carousel", "blog", "reel"];

/**
 * Called by the page just after a draft is approved: what the
 * photographer's edits teach, if anything. Approving itself never waits
 * for this.
 */
export const POST = handle(async (request: Request, { params }: Context) => {
  const { id } = await params;
  // Edits on the sample shoot teach nothing.
  if (await quietOnSample(id)) return Response.json({ preference: null });
  const body = await readJson(request);
  const kind = KINDS.find((k) => k === body.kind);
  if (!kind) throw badRequest("Unknown draft type.");
  return Response.json({ preference: await learnFromEdits(id, kind) });
});
