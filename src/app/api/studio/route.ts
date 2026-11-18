import { applyBrandVoicePatch, deleteProfile, findSampleLeaks, getBrandVoice, profileText } from "@/lib/brandVoice";
import { creatorParam } from "@/lib/creatorParam";
import { getCreator } from "@/lib/creators";
import { handle, readJson } from "@/lib/http";
import type { BrandVoice } from "@/lib/types";

/** The saved voice plus any names from the samples found in the profile. */
function reply(voice: BrandVoice): Response {
  const leaks = voice.profile ? findSampleLeaks(voice.samples, profileText(voice.profile)) : [];
  return Response.json({ voice, leaks });
}

async function creator(request: Request): Promise<string> {
  const id = creatorParam(request);
  await getCreator(id);
  return id;
}

export const GET = handle(async (request: Request) => reply(await getBrandVoice(await creator(request))));

export const PATCH = handle(async (request: Request) => {
  const id = await creator(request);
  return reply(await applyBrandVoicePatch(await readJson(request), id));
});

/** Removes the profile. Samples are kept; drafts go back to the default voice. */
export const DELETE = handle(async (request: Request) => reply(await deleteProfile(await creator(request))));
