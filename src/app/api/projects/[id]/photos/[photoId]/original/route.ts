import { handle, readJson } from "@/lib/http";
import { finishOriginal, readOriginal, startOriginal } from "@/lib/store";

type Context = { params: Promise<{ id: string; photoId: string }> };

/**
 * A photo's untouched original. POST says where to send it (straight to
 * storage, never through this server), PATCH records it once it's there,
 * GET downloads it.
 */
export const POST = handle(async (request: Request, { params }: Context) => {
  const { id, photoId } = await params;
  const body = await readJson(request);
  return Response.json(await startOriginal(id, photoId, { name: body.name, type: body.type, size: body.size }));
});

/** Records the original once the browser has finished sending it to storage. */
export const PATCH = handle(async (request: Request, { params }: Context) => {
  const { id, photoId } = await params;
  const body = await readJson(request);
  return Response.json({ project: await finishOriginal(id, photoId, { name: body.name, type: body.type }) });
});

/**
 * Serves the original: a short-lived storage link when hosted, the file itself
 * locally. `?inline=1` serves videos inline with HTTP Range support so `<video>`
 * playback and seeking work in Safari and Chrome.
 */
export const GET = handle(async (request: Request, { params }: Context) => {
  const { id, photoId } = await params;
  const inline = new URL(request.url).searchParams.get("inline") === "1";
  const found = await readOriginal(id, photoId, { inline });
  if ("link" in found) return Response.redirect(found.link, 302);
  const body = new Uint8Array(found.bytes);
  if (inline) {
    const total = body.byteLength;
    const range = request.headers.get("range");
    const baseHeaders: Record<string, string> = {
      "Content-Type": found.mimeType,
      "Content-Disposition": `inline; filename*=UTF-8''${encodeURIComponent(found.name)}`,
      "Accept-Ranges": "bytes",
      "Cache-Control": "private, max-age=300",
      "X-Content-Type-Options": "nosniff",
    };
    if (range) {
      const match = /^bytes=(\d*)-(\d*)$/.exec(range.trim());
      if (!match) {
        return new Response(null, { status: 416, headers: { ...baseHeaders, "Content-Range": `bytes */${total}` } });
      }
      const start = match[1] ? Number(match[1]) : Math.max(0, total - Number(match[2] || 0));
      const end = match[2] ? Math.min(total - 1, Number(match[2])) : total - 1;
      if (!Number.isFinite(start) || !Number.isFinite(end) || start < 0 || start > end || start >= total) {
        return new Response(null, { status: 416, headers: { ...baseHeaders, "Content-Range": `bytes */${total}` } });
      }
      const slice = body.subarray(start, end + 1);
      return new Response(slice, {
        status: 206,
        headers: {
          ...baseHeaders,
          "Content-Range": `bytes ${start}-${end}/${total}`,
          "Content-Length": String(slice.byteLength),
        },
      });
    }
    return new Response(body, {
      headers: {
        ...baseHeaders,
        "Content-Length": String(total),
      },
    });
  }
  return new Response(body, {
    headers: {
      "Content-Type": found.mimeType,
      "Content-Disposition": `attachment; filename*=UTF-8''${encodeURIComponent(found.name)}`,
      "Cache-Control": "private, no-store",
      "Content-Security-Policy": "default-src 'none'; sandbox",
      "X-Content-Type-Options": "nosniff",
    },
  });
});
