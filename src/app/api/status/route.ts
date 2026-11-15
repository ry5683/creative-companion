import { connection } from "next/server";
import { providerName } from "@/lib/ai/provider";

/** Tells the browser which AI provider is active. Never returns the key. */
export async function GET() {
  // Read the environment at request time, not when the app is built.
  await connection();
  return Response.json({ provider: providerName() });
}
