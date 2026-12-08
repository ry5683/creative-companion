import { DEFAULT_CREATOR_ID } from "@/lib/creators";
import { badRequest } from "@/lib/errors";
import { handle } from "@/lib/http";
import { forgetPastWork, type PastSource } from "@/lib/pastWork";
import { PLATFORMS } from "@/lib/platforms";

type Context = { params: Promise<{ creatorId: string }> };

const SOURCES: readonly PastSource[] = [...PLATFORMS, "blog"];

/** Forgets the posts read from one source (?source=instagram, or blog). They are read again only if it's connected again. */
export const DELETE = handle(async (request: Request, { params }: Context) => {
  const { creatorId } = await params;
  if (creatorId !== DEFAULT_CREATOR_ID) throw badRequest("Only your own voice learns from your posts.");
  const source = new URL(request.url).searchParams.get("source");
  if (!SOURCES.includes(source as PastSource)) throw badRequest("Which posts should I forget?");
  await forgetPastWork(creatorId, source as PastSource);
  return Response.json({ ok: true });
});
