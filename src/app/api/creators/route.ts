import { addClientVoice } from "@/lib/clientVoices";
import { createCreator, listCreators } from "@/lib/creators";
import { AppError } from "@/lib/errors";
import { testingToolsEnabled } from "@/lib/features";
import { handle, readJson } from "@/lib/http";

/** Every voice: the studio's own, client voices, and fictional testing profiles when testing tools are on. */
export const GET = handle(async () => Response.json({ creators: await listCreators() }));

/**
 * Adds a voice. `{ name, client: true }` adds a client voice (Studio).
 * With testing tools on, `{ name, fictional }` adds a testing profile.
 */
export const POST = handle(async (request: Request) => {
  const body = await readJson(request);
  if (body.client === true) return Response.json({ creator: await addClientVoice(body.name) }, { status: 201 });
  if (!testingToolsEnabled()) {
    throw new AppError(403, "TESTING_TOOLS_OFF", "Adding creator profiles is a testing tool and is turned off in this version.");
  }
  return Response.json({ creator: await createCreator({ name: body.name, fictional: body.fictional }) }, { status: 201 });
});
