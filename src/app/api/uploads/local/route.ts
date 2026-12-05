import { AppError } from "@/lib/errors";
import { handle } from "@/lib/http";
import { getStorage, isHosted } from "@/lib/storage";
import { checkLocalUpload } from "@/lib/uploads";

/**
 * Takes a file sent straight from the browser, on this computer only.
 * Hosted, the browser sends files to Supabase instead (see lib/uploads.ts).
 */
export const PUT = handle(async (request: Request) => {
  if (isHosted()) throw new AppError(404, "NOT_FOUND", "Not found.");
  const { key, mimeType } = checkLocalUpload(new URL(request.url));
  const sent = (request.headers.get("content-type") ?? "").split(";")[0].trim();
  if (sent !== mimeType) throw new AppError(400, "BAD_REQUEST", "That file's type doesn't match its upload link.");
  const bytes = Buffer.from(await request.arrayBuffer());
  if (bytes.length === 0) throw new AppError(400, "BAD_REQUEST", "That file is empty.");
  await getStorage().writeBlob(key, bytes, mimeType);
  return Response.json({ ok: true });
});
