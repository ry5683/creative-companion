import { connection } from "next/server";
import { badRequest } from "@/lib/errors";
import { handle, readJson } from "@/lib/http";
import { planVoice } from "@/lib/voiceAgent/agent";
import { readSnapshot, type ShootInfo } from "@/lib/voiceAgent/plan";
import { listProjects } from "@/lib/store";

/** How many of your shoots he's told about, newest first: enough for "last week's wedding". */
const SHOOTS = 40;

/**
 * Voice control: what you said, plus the page you're on, becomes a plan of
 * taps and typing (see lib/voiceAgent). Signed in only (handle() checks);
 * counts toward the AI allowance like any other call.
 */
export const POST = handle(async (request: Request) => {
  await connection();
  const body = await readJson(request);
  const text = typeof body.text === "string" ? body.text.trim().slice(0, 500) : "";
  if (!text) throw badRequest("Say what you'd like me to do.");
  const page = readSnapshot(body.page);
  if (!page) throw badRequest("The page didn't come through. Try again.");
  const after = Array.isArray(body.after) ? body.after.filter((a): a is string => typeof a === "string").slice(0, 6).map((a) => a.slice(0, 200)) : [];
  // Your shoots, so he can work on ones that aren't on screen (the tour's sample is left out).
  const shoots: ShootInfo[] = (await listProjects())
    .filter((p) => !p.sample)
    .slice(0, SHOOTS)
    .map((p) => ({ id: p.id, name: p.name, updated: p.updatedAt.slice(0, 10), drafts: (p.drafts ?? []).map((d) => `${d.kind}: ${d.state === "check" ? "written, not approved" : d.state === "write" ? "not written" : "approved"}`) }));
  const today = typeof body.today === "string" && /^\d{4}-\d{2}-\d{2}$/.test(body.today) ? body.today : undefined;
  return Response.json(await planVoice(text, page, { after, shoots, today }));
});
