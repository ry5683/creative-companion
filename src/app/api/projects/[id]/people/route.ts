import { badRequest } from "@/lib/errors";
import { handle, readJson } from "@/lib/http";
import { fillPeople, nameCurrentPhoto } from "@/lib/people";
import { quietOnSample, refuseOnSample } from "@/lib/sampleShoot";

/** An AI call: room for a slow reply on the host (see tests/hosted.test.ts). */
export const maxDuration = 300;

type Context = { params: Promise<{ id: string }> };

/**
 * `{ action: "fill" }`: fills in who is in photos from Lightroom or Resolve
 * names, when there is something new (otherwise no AI call).
 * `{ action: "name", name }`: "That's Priya" for the photo selected in
 * Lightroom right now; then fills.
 */
export const POST = handle(async (request: Request, { params }: Context) => {
  const { id } = await params;
  const body = await readJson(request);
  const sample = await quietOnSample(id);
  if (sample && body.action === "fill") return Response.json({ project: sample });
  if (sample) await refuseOnSample(id);
  if (body.action === "name") {
    const { photoName } = await nameCurrentPhoto(id, typeof body.name === "string" ? body.name : "");
    return Response.json({ project: await fillPeople(id), photoName });
  }
  if (body.action === "fill") return Response.json({ project: await fillPeople(id) });
  throw badRequest("Say fill or name.");
});
