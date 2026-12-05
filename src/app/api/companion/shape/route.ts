import { connection } from "next/server";
import { badRequest } from "@/lib/errors";
import { handle, readJson } from "@/lib/http";
import { drawShape } from "@/lib/shapeDraw";

/**
 * A costume for the companion that isn't built in ("turn into a giraffe").
 * Signed in only (handle() checks); counts toward the AI allowance like
 * any other call. Replies { shape: null } when Claude's drawing didn't pass
 * the checks.
 */
export const POST = handle(async (request: Request) => {
  await connection();
  const body = await readJson(request);
  if (typeof body.name !== "string" || !body.name.trim()) throw badRequest("Say what he should turn into.");
  return Response.json(await drawShape(body.name));
});
