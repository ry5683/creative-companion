import { connection } from "next/server";
import { cloudTranscriptionAllowed, testingToolsEnabled } from "@/lib/features";
import { handle, readJson } from "@/lib/http";
import { currentPlanId, needsPlan } from "@/lib/billing/plan";
import { PLANS } from "@/lib/plans";
import { getSettings, updateSettings } from "@/lib/settings";
import { isHosted } from "@/lib/storage";
import { cloudReady, transcriptionProviderName, whisperReady } from "@/lib/transcription/provider";

/** The app's settings plus what this installation can do (which transcribers are ready, testing tools, hosted). */
async function reply(): Promise<Response> {
  const settings = await getSettings();
  // Someone back on Free after the trial keeps their first platforms.
  const cap = PLANS[await currentPlanId()].platforms;
  if (cap !== null) settings.platforms = settings.platforms.slice(0, cap);
  return Response.json({
    settings,
    platformLimit: cap,
    transcription: {
      active: transcriptionProviderName(settings.transcription),
      localReady: whisperReady(),
      cloudReady: cloudReady(),
      cloudAllowed: cloudTranscriptionAllowed(),
    },
    testingTools: testingToolsEnabled(),
    hosted: isHosted(),
  });
}

/** Settings for this installation (see lib/settings.ts). */
export const GET = handle(async () => {
  await connection();
  return reply();
});

/** Changes settings, then replies as GET does. */
export const PATCH = handle(async (request: Request) => {
  const patch = await readJson(request);
  const cap = PLANS[await currentPlanId()].platforms;
  if (cap !== null && Array.isArray(patch.platforms) && patch.platforms.length > cap) {
    throw needsPlan("creator", `Free previews ${cap} platforms at a time. Every platform comes with Creator.`);
  }
  await updateSettings(patch);
  return reply();
});
