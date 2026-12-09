import { requireFeature } from "@/lib/billing/plan";
import { AppError, badRequest } from "@/lib/errors";
import { handle, readJson } from "@/lib/http";
import { readDate } from "@/lib/weekPlan";
import { changeWeekPost, makeWeekPlan, removeWeekPlan } from "@/lib/weekPlanServer";
import { featureOn } from "@/lib/readinessServer";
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
  // The week planner is hidden until planning posts works end to end (lib/readiness.ts); the companion's jobs can't reach it either.
  if (!(await featureOn("planReminders"))) throw new AppError(503, "PLANNING_OFF", "Planning a week of posts isn't available yet.");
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
