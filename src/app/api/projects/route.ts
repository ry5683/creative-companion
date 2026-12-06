import { bearerToken } from "@/lib/auth";
import { currentPlanId, requireFeature } from "@/lib/billing/plan";
import { DEFAULT_CREATOR_ID, getCreator } from "@/lib/creators";
import { handle, readJson } from "@/lib/http";
import { createShoot } from "@/lib/newShoot";
import { listProjects } from "@/lib/store";

/** Every shoot, as a short summary for lists. */
export const GET = handle(async () => Response.json({ projects: await listProjects() }));

/**
 * Makes a shoot. `{ name, creatorId }`, and from New shoot also `client`
 * (empty for your own work), `make` (the drafts to write) and `note`
 * (`{ text, source, transcription }`).
 */
export const POST = handle(async (request: Request) => {
  const body = await readJson(request);
  const plan = await currentPlanId();
  // Only the Lightroom plugin and the Resolve script sign in with a token instead of a cookie.
  if (bearerToken(request)) await requireFeature("editorPlugins", plan);
  const creatorId = typeof body.creatorId === "string" ? body.creatorId : DEFAULT_CREATOR_ID;
  await getCreator(creatorId);
  const note = typeof body.note === "object" && body.note !== null ? (body.note as Record<string, unknown>) : undefined;
  const project = await createShoot({
    name: typeof body.name === "string" ? body.name : "",
    creatorId,
    client: body.client,
    make: body.make,
    note,
    plan,
  });
  return Response.json({ project }, { status: 201 });
});
