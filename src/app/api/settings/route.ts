import { connection } from "next/server";
import { cloudTranscriptionAllowed, testingToolsEnabled } from "@/lib/features";
import { AppError } from "@/lib/errors";
import { handle, readJson } from "@/lib/http";
import { currentPlanId, needsPlan } from "@/lib/billing/plan";
import { PAID_PLATFORMS, PLANS } from "@/lib/plans";
import { getSettings, updateSettings } from "@/lib/settings";
import { isHosted } from "@/lib/storage";
import { cloudReady, transcriptionProviderName, whisperReady } from "@/lib/transcription/provider";

/**
 * How many platforms the person's plan previews at once (null = all).
 * Settings must still load when the plan can't be checked (for example while
 * the plans migration isn't applied yet): then Free's cap stands in, the same
 * plan an unknown plan row reads as.
 */
async function platformCap(): Promise<number | null> {
  try {
    return PLANS[await currentPlanId()].platforms;
  } catch (error) {
    if (error instanceof AppError && error.code === "PLAN_UNAVAILABLE") return PLANS.free.platforms;
    throw error;
  }
}

/** The app's settings plus what this installation can do (which transcribers are ready, testing tools, hosted). */
async function reply(): Promise<Response> {
  const settings = await getSettings();
  // Someone back on Free after the trial keeps their first platforms.
  const cap = await platformCap();
  if (cap !== null) {
    const free = settings.platforms.filter((p) => !PAID_PLATFORMS.includes(p));
    settings.platforms = (free.length ? free : ["instagram" as const]).slice(0, cap);
  }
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
  const cap = await platformCap();
  if (cap !== null && Array.isArray(patch.platforms) && patch.platforms.length > cap) {
    throw needsPlan("creator", `Free previews ${cap} platforms at a time. Every platform comes with Creator.`);
  }
  if (cap !== null && Array.isArray(patch.platforms) && patch.platforms.some((p) => PAID_PLATFORMS.includes(p))) {
    throw needsPlan("creator", "Pinterest and Google Business Profile come with Creator.");
  }
  await updateSettings(patch);
  return reply();
});
