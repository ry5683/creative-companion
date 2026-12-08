import { connection } from "next/server";
import { handle, readJson } from "@/lib/http";
import { makeThrowback, throwbackOffer } from "@/lib/throwbackServer";

/** Whether this is a slow week, and the past shoots worth bringing back (lib/throwbackServer.ts). */
export const GET = handle(async () => {
  await connection();
  return Response.json(await throwbackOffer());
});

/** Makes a throwback from a past shoot: `{ projectId }`. Replies with the new shoot. */
export const POST = handle(async (request: Request) => {
  const body = await readJson(request);
  return Response.json({ project: await makeThrowback(body.projectId) }, { status: 201 });
});
