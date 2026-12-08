import { badRequest } from "@/lib/errors";
import { handle, readJson } from "@/lib/http";
import { reviseDraft } from "@/lib/revise";
import type { DraftKind } from "@/lib/types";
import { refuseOnSample } from "@/lib/sampleShoot";

/** AI calls can take a minute or more (and one retry); hosts stop functions sooner by default. */
export const maxDuration = 300;

type Context = { params: Promise<{ id: string }> };

const KINDS: DraftKind[] = ["narrative", "carousel", "blog", "reel"];

/** Rewrites only the rejected parts of a draft; approved parts are kept word for word. */
export const POST = handle(async (request: Request, { params }: Context) => {
  const { id } = await params;
  await refuseOnSample(id);
  const body = await readJson(request);
  const kind = KINDS.find((k) => k === body.kind);
  if (!kind) throw badRequest("Unknown draft type.");
  // wordsOnly (a tone): photos, order and beat timing stay as they are.
  return Response.json({ project: await reviseDraft(id, kind, { wordsOnly: body.wordsOnly === true }) });
});
