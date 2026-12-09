import { after } from "next/server";
import { requireFeature } from "@/lib/billing/plan";
import { badRequest } from "@/lib/errors";
import { handle, readJson } from "@/lib/http";
import { startSession, stopSession, updateSession } from "@/lib/lightroom";
import { refuseOnSample } from "@/lib/sampleShoot";
import { draftExport } from "@/lib/exportDrafts";

type Context = { params: Promise<{ id: string }> };

/** After a session stops, the companion writes the export's posts (story first, then the posts): room for both. */
export const maxDuration = 300;

/**
 * Used by the Lightroom Classic plugin and the DaVinci Resolve script: start a
 * session on this shoot (`source: "resolve"` for a Resolve timeline), send
 * what the photographer has done since the last update, and stop it.
 * Stopping is the export being done: once the answer is sent, the companion
 * writes its posts and leaves them for your yes (lib/exportDrafts.ts).
 */
export const POST = handle(async (request: Request, { params }: Context) => {
  const { id } = await params;
  await refuseOnSample(id);
  const body = await readJson(request);
  const sessionId = typeof body.sessionId === "string" ? body.sessionId : "";
  if (body.action === "start") {
    // Only starting is checked: a session already running can always send its last update and stop.
    await requireFeature("editorPlugins");
    const { session } = await startSession(id, { source: body.source, timeline: body.timeline });
    return Response.json({ session: { id: session.id, startedAt: session.startedAt } }, { status: 201 });
  }
  if (!sessionId) throw badRequest("Which session?");
  if (body.action === "update") {
    const session = await updateSession(id, sessionId, { seen: body.seen, photos: body.photos, current: body.current });
    return Response.json({ session: { id: session.id, seen: session.seen, photos: session.photos.length } });
  }
  if (body.action === "stop") {
    const session = await stopSession(id, sessionId);
    after(() => draftExport(id, session.id));
    return Response.json({ session: { id: session.id, endedAt: session.endedAt } });
  }
  throw badRequest("Say start, update or stop.");
});
