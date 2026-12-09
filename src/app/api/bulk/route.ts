import { badRequest } from "@/lib/errors";
import { handle, readJson } from "@/lib/http";
import { applyBulk, previewBulk, readBulkRequest, readChanges } from "@/lib/bulkEditServer";

/** A rewrite is one AI call for every caption together. */
export const maxDuration = 120;

/**
 * Bulk edits (lib/bulkEdit.ts): `action: "preview"` works out every change
 * without saving ({ find, replace } or { rewrite }, and `shoots`), and
 * `action: "apply"` saves the `changes` you kept.
 */
export const POST = handle(async (request: Request) => {
  const body = await readJson(request);
  if (body.action === "preview") return Response.json(await previewBulk(readBulkRequest(body)));
  if (body.action === "apply") return Response.json({ saved: await applyBulk(readChanges(body.changes)) });
  throw badRequest("Say preview or apply.");
});
