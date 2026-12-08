import { bearerToken } from "@/lib/auth";
import { currentPlanId, requireFeature } from "@/lib/billing/plan";
import { addClientVoice } from "@/lib/clientVoices";
import { DEFAULT_CREATOR_ID, getCreator } from "@/lib/creators";
import { handle, readJson } from "@/lib/http";
import { createShoot } from "@/lib/newShoot";
import { listProjects } from "@/lib/store";

/** Every shoot, as a short summary for lists. */
export const GET = handle(async () => Response.json({ projects: await listProjects() }));

/**
 * Makes a shoot. `{ name, creatorId }`, and from New shoot also `client`
 * (empty for your own work), `make` (the drafts to write), `note`
 * (`{ text, source, transcription }`) and `clientVoice: true` to write in
 * the client's own voice rather than yours (Studio).
 */
export const POST = handle(async (request: Request) => {
  const body = await readJson(request);
  const plan = await currentPlanId();
  // Only the Lightroom plugin and the Resolve script sign in with a token instead of a cookie.
  if (bearerToken(request)) await requireFeature("editorPlugins", plan);
  let creatorId = typeof body.creatorId === "string" ? body.creatorId : DEFAULT_CREATOR_ID;
  // "Write in their voice" (Studio): the shoot belongs to the client's own voice, made the first time.
  if (body.clientVoice === true && typeof body.client === "string" && body.client.trim()) {
    creatorId = (await addClientVoice(body.client)).id;
  }
  const creator = await getCreator(creatorId);
  if (creator.client) await requireFeature("clientVoices", plan);
  const note = typeof body.note === "object" && body.note !== null ? (body.note as Record<string, unknown>) : undefined;
  const project = await createShoot({
    name: typeof body.name === "string" ? body.name : "",
    creatorId,
    client: body.client,
    make: body.make,
    note,
    gallery: body.gallery,
    throwbackWhen: body.throwbackWhen,
    plan,
  });
  return Response.json({ project }, { status: 201 });
});
