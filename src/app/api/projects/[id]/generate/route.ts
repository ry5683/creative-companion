import { currentPlanId, requireOutputs } from "@/lib/billing/plan";
import { checkVoiceOf } from "@/lib/clientVoices";
import { badRequest } from "@/lib/errors";
import { getProject } from "@/lib/store";
import { handle, readJson } from "@/lib/http";
import { generateDraft } from "@/lib/service";
import type { DraftKind } from "@/lib/types";
import { refuseOnSample } from "@/lib/sampleShoot";

/** AI calls can take a minute or more (and one retry); hosts stop functions sooner by default. */
export const maxDuration = 300;

type Context = { params: Promise<{ id: string }> };

const KINDS: DraftKind[] = ["narrative", "carousel", "blog", "reel"];

/**
 * Writes one draft (`kind`: narrative, carousel, blog or reel) with the AI.
 * `force: true` replaces a draft that was already edited or approved; without it, that is refused.
 * `photosOnly: true` (setup on Home) writes from the photos alone when there are no notes yet.
 */
export const POST = handle(async (request: Request, { params }: Context) => {
  const { id } = await params;
  await refuseOnSample(id);
  const body = await readJson(request);
  const kind = KINDS.find((k) => k === body.kind);
  if (!kind) throw badRequest("Unknown draft type.");
  // The story behind the posts is written for every plan.
  if (kind !== "narrative") requireOutputs([kind], await currentPlanId());
  await checkVoiceOf(await getProject(id));
  const project = await generateDraft(id, kind, { force: body.force === true, photosOnly: body.photosOnly === true });
  return Response.json({ project });
});
