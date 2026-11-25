import { badRequest } from "@/lib/errors";
import { handle, readJson } from "@/lib/http";
import { generateDraft } from "@/lib/service";
import type { DraftKind } from "@/lib/types";

/** AI calls can take a minute or more (and one retry); hosts stop functions sooner by default. */
export const maxDuration = 300;

type Context = { params: Promise<{ id: string }> };

const KINDS: DraftKind[] = ["narrative", "carousel", "blog", "reel"];

export const POST = handle(async (request: Request, { params }: Context) => {
  const { id } = await params;
  const body = await readJson(request);
  const kind = KINDS.find((k) => k === body.kind);
  if (!kind) throw badRequest("Unknown draft type.");
  const project = await generateDraft(id, kind, { force: body.force === true });
  return Response.json({ project });
});
