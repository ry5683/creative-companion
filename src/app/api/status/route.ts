import { connection } from "next/server";
import { providerName } from "@/lib/ai/provider";
import { getSettings } from "@/lib/settings";
import { transcriptionProviderName } from "@/lib/transcription/provider";

/** Tells the browser which providers are active. Never returns a key. */
export async function GET() {
  // Read the environment at request time, not when the app is built.
  await connection();
  const { transcription } = await getSettings();
  return Response.json({ provider: providerName(), transcription: transcriptionProviderName(transcription) });
}
