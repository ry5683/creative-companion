import { extractProfile, findSampleLeaks, profileText } from "@/lib/brandVoice";
import { creatorParam } from "@/lib/creatorParam";
import { getCreator } from "@/lib/creators";
import { handle, readJson } from "@/lib/http";

/** Writes a voice profile from the saved samples. */
export const POST = handle(async (request: Request) => {
  const creatorId = creatorParam(request);
  await getCreator(creatorId);
  const body = await readJson(request);
  const voice = await extractProfile({ force: body.force === true, creatorId });
  const leaks = voice.profile ? findSampleLeaks(voice.samples, profileText(voice.profile)) : [];
  return Response.json({ voice, leaks });
});
