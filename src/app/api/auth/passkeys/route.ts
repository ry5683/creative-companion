import { connection } from "next/server";
import { badRequest } from "@/lib/errors";
import { handle, readJson } from "@/lib/http";
import { passkeyError, passkeySupabase, readCeremony } from "@/lib/passkeyServer";
import { featureOn } from "@/lib/readinessServer";
import { isHosted } from "@/lib/storage";

/**
 * The signed-in person's passkeys, for Settings > You > Sign-in.
 * GET lists them (and says whether passkeys are on at all), POST saves a new
 * one made with a challenge from ./options, DELETE ?id= removes one.
 */
export const GET = handle(async () => {
  await connection();
  if (!isHosted() || !(await featureOn("passkeys"))) return Response.json({ available: false, passkeys: [] });
  const supabase = await passkeySupabase();
  const { data, error } = await supabase.auth.passkey.list();
  if (error) throw passkeyError(error, "add");
  const passkeys = (data ?? []).map((p) => ({
    id: p.id,
    name: p.friendly_name || "Passkey",
    createdAt: p.created_at,
    lastUsedAt: p.last_used_at ?? null,
  }));
  return Response.json({ available: true, passkeys });
});

export const POST = handle(async (request: Request) => {
  await connection();
  const supabase = await passkeySupabase();
  const { challengeId, credential } = readCeremony(await readJson(request));
  const { data, error } = await supabase.auth.passkey.verifyRegistration({ challengeId, credential: credential as never });
  if (error || !data) throw passkeyError(error ?? {}, "add");
  return Response.json({ added: true, name: data.friendly_name || "Passkey" });
});

export const DELETE = handle(async (request: Request) => {
  await connection();
  const id = new URL(request.url).searchParams.get("id") ?? "";
  if (!/^[A-Za-z0-9-]{8,100}$/.test(id)) throw badRequest("Which passkey? Try again from Settings.");
  const supabase = await passkeySupabase();
  const { error } = await supabase.auth.passkey.delete({ passkeyId: id });
  if (error) throw passkeyError(error, "add");
  return Response.json({ removed: true });
});
