import { createCreator, listCreators } from "@/lib/creators";
import { handle, readJson } from "@/lib/http";

export const GET = handle(async () => Response.json({ creators: await listCreators() }));

/** Creates a creator. New creators are fictional unless told otherwise. */
export const POST = handle(async (request: Request) => {
  const body = await readJson(request);
  return Response.json({ creator: await createCreator({ name: body.name, fictional: body.fictional }) }, { status: 201 });
});
