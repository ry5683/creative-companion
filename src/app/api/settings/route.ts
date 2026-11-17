import { connection } from "next/server";
import { handle, readJson } from "@/lib/http";
import { getSettings, updateSettings } from "@/lib/settings";
import { cloudReady, transcriptionProviderName, whisperReady } from "@/lib/transcription/provider";

async function reply(): Promise<Response> {
  const settings = await getSettings();
  return Response.json({
    settings,
    transcription: {
      active: transcriptionProviderName(settings.transcription),
      localReady: whisperReady(),
      cloudReady: cloudReady(),
    },
  });
}

export const GET = handle(async () => {
  await connection();
  return reply();
});

export const PATCH = handle(async (request: Request) => {
  await updateSettings(await readJson(request));
  return reply();
});
