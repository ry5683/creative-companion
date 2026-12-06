import { connection } from "next/server";
import { cloudTranscriptionAllowed, testingToolsEnabled } from "@/lib/features";
import { handle, readJson } from "@/lib/http";
import { getSettings, updateSettings } from "@/lib/settings";
import { isHosted } from "@/lib/storage";
import { cloudReady, transcriptionProviderName, whisperReady } from "@/lib/transcription/provider";

/** The app's settings plus what this installation can do (which transcribers are ready, testing tools, hosted). */
async function reply(): Promise<Response> {
  const settings = await getSettings();
  return Response.json({
    settings,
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
  await updateSettings(await readJson(request));
  return reply();
});
