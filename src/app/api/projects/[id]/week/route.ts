import { requireFeature } from "@/lib/billing/plan";
import { badRequest } from "@/lib/errors";
import { handle, readJson } from "@/lib/http";
import { readDate } from "@/lib/weekPlan";
import { changeWeekPost, makeWeekPlan, removeWeekPlan } from "@/lib/weekPlanServer";
import { refuseOnSample } from "@/lib/sampleShoot";

/** AI calls can take a minute or more (and one retry); hosts stop functions sooner by default. */
export const maxDuration = 300;

type Context = { params: Promise<{ id: string }> };

/** Plans a week of posts from the shoot (Studio), starting on `startsOn` ("YYYY-MM-DD"). Replaces an earlier plan. */
export const POST = handle(async (request: Request, { params }: Context) => {
  const { id } = await params;
  await refuseOnSample(id);
  const body = await readJson(request);
  const startsOn = readDate(body.startsOn);
  if (!startsOn) throw badRequest("Pick the day the week starts.");
  await requireFeature("weekPlanner");
  return Response.json({ project: await makeWeekPlan(id, startsOn) });
});

/** Edits one post of the plan: `caption`, or `done` once it has gone out. */
export const PATCH = handle(async (request: Request, { params }: Context) => {
  const { id } = await params;
  await refuseOnSample(id);
  const body = await readJson(request);
  if (typeof body.postId !== "string") throw badRequest("Say which post to change.");
  return Response.json({ project: await changeWeekPost(id, body.postId, { caption: body.caption, done: body.done }) });
});

/** Removes the plan. */
export const DELETE = handle(async (_request: Request, { params }: Context) => {
  const { id } = await params;
  return Response.json({ project: await removeWeekPlan(id) });
});
