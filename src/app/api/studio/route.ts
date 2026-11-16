import { applyBrandVoicePatch, deleteProfile, findSampleLeaks, getBrandVoice, profileText } from "@/lib/brandVoice";
import { handle, readJson } from "@/lib/http";
import type { BrandVoice } from "@/lib/types";

/** The saved voice plus any names from the samples found in the profile. */
function reply(voice: BrandVoice): Response {
  const leaks = voice.profile ? findSampleLeaks(voice.samples, profileText(voice.profile)) : [];
  return Response.json({ voice, leaks });
}

export const GET = handle(async () => reply(await getBrandVoice()));

export const PATCH = handle(async (request: Request) => reply(await applyBrandVoicePatch(await readJson(request))));

/** Removes the profile. Samples are kept; drafts go back to the default voice. */
export const DELETE = handle(async () => reply(await deleteProfile()));
