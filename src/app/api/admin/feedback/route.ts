import { connection } from "next/server";
import { badRequest } from "@/lib/errors";
import { handle, readJson } from "@/lib/http";
import { loadFeedback, markFeedback } from "@/lib/admin/server";

/** The feedback inbox: open notes (or ?done=1 for finished ones), newest first. Founder only. */
export const GET = handle(async (request: Request) => {
  await connection();
  const done = new URL(request.url).searchParams.get("done") === "1";
  return Response.json(await loadFeedback(done), { headers: { "Cache-Control": "no-store" } });
});

/** Marks a note done, or open again: { id, done }. Founder only. */
export const POST = handle(async (request: Request) => {
  await connection();
  const body = await readJson(request);
  const id = Number(body.id);
  if (!Number.isSafeInteger(id) || id < 1) throw badRequest("Which note?");
  await markFeedback(id, body.done !== false);
  return Response.json({ ok: true });
});
