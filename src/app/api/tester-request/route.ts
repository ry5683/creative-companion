import { connection } from "next/server";
import { currentUser } from "@/lib/auth";
import { checkBodySize, handle, readJson } from "@/lib/http";
import { askToBeTester, myTesterRequest } from "@/lib/joining";
import { siteAddress } from "@/lib/letIn";
import { cleanNote } from "@/lib/admin/invites";
import { isHosted } from "@/lib/storage";

/** Where your tester request stands: none, waiting, approved or declined. */
export const GET = handle(async () => {
  await connection();
  return Response.json({ status: await myTesterRequest() }, { headers: { "Cache-Control": "no-store" } });
});

/** Asks to be a tester: { note? }. Only the founder can say yes, on the admin board. */
export const POST = handle(async (request: Request) => {
  await connection();
  checkBodySize(request, 4 * 1024, "That's too much to send.");
  const body = await readJson(request);
  const email = isHosted() ? ((await currentUser())?.email ?? null) : null;
  const status = await askToBeTester(cleanNote(body.note), email, siteAddress(request));
  return Response.json({ status });
});
