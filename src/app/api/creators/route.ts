import { createCreator, listCreators } from "@/lib/creators";
import { AppError } from "@/lib/errors";
import { testingToolsEnabled } from "@/lib/features";
import { handle, readJson } from "@/lib/http";

/** Every creator profile (the studio, plus fictional testing profiles when testing tools are on). */
export const GET = handle(async () => Response.json({ creators: await listCreators() }));

/** Creates a creator. New creators are fictional unless told otherwise. */
export const POST = handle(async (request: Request) => {
  if (!testingToolsEnabled()) {
    throw new AppError(403, "TESTING_TOOLS_OFF", "Adding creator profiles is a testing tool and is turned off in this version.");
  }
  const body = await readJson(request);
  return Response.json({ creator: await createCreator({ name: body.name, fictional: body.fictional }) }, { status: 201 });
});
