import { badRequest } from "@/lib/errors";
import { handle, readJson } from "@/lib/http";
import { contradictPreference, recordFeedback } from "@/lib/learning";
import type { DraftKind, FeedbackScope, PreferenceTarget } from "@/lib/types";
import { quietOnSample, refuseOnSample } from "@/lib/sampleShoot";

type Context = { params: Promise<{ id: string }> };

const KINDS: DraftKind[] = ["narrative", "carousel", "blog", "reel"];
const SCOPES: FeedbackScope[] = ["draft", "project", "creator", "fact"];
const TARGETS: PreferenceTarget[] = ["all", "narrative", "carousel", "blog", "reel"];

/**
 * One yes, no or comment on a draft or part of one, or "this preference
 * does not fit here" when `contradict` names a preference.
 */
export const POST = handle(async (request: Request, { params }: Context) => {
  const { id } = await params;
  const body = await readJson(request);
  // On the tour's sample shoot a yes goes through (teaching nothing); anything that asks for a rewrite is refused.
  const sample = await quietOnSample(id);
  if (sample && body.verdict === "approve" && typeof body.contradict !== "string") return Response.json({ project: sample, event: null, preference: null });
  if (sample) await refuseOnSample(id);
  const kind = KINDS.find((k) => k === body.kind);
  if (!kind) throw badRequest("Unknown draft type.");
  const text = typeof body.text === "string" ? body.text : "";
  if (typeof body.contradict === "string") {
    return Response.json(await contradictPreference(id, body.contradict, kind, text));
  }
  const verdict = body.verdict === "approve" || body.verdict === "reject" || body.verdict === "comment" ? body.verdict : null;
  if (!verdict) throw badRequest("Say yes, no, or what should change.");
  return Response.json(
    await recordFeedback(id, {
      kind,
      component: typeof body.component === "string" ? body.component : "whole",
      verdict,
      text,
      scope: SCOPES.find((s) => s === body.scope),
      appliesTo: TARGETS.find((t) => t === body.appliesTo),
      source: body.source === "voice" ? "voice" : "manual",
      reason: body.reason === "facts" ? "facts" : undefined,
    }),
  );
});
