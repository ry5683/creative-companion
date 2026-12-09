import { connection } from "next/server";
import { accountDeletionAvailable, deleteMyAccount } from "@/lib/accountDeletion";
import { clearActivity, serverSupabase } from "@/lib/auth";
import { badRequest } from "@/lib/errors";
import { handle, readJson } from "@/lib/http";

const noStore = { headers: { "Cache-Control": "no-store" } };

/** Whether this server can delete accounts (lib/accountDeletion.ts). */
export const GET = handle(async () => Response.json({ available: accountDeletionAvailable() }, noStore));

/** Deletes the signed-in person's account and everything in it: `{ confirm: "delete" }`. Then signs this browser out. */
export const DELETE = handle(async (request: Request) => {
  await connection();
  if ((await readJson(request)).confirm !== "delete") throw badRequest("Please confirm that you want to delete your account.");
  await deleteMyAccount();
  const supabase = await serverSupabase();
  await supabase.auth.signOut({ scope: "local" }).catch(() => undefined);
  await clearActivity().catch(() => undefined);
  return Response.json({ deleted: true }, noStore);
});
