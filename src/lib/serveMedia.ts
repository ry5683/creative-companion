/**
 * Sends a video for playing in the page (not downloading), honoring the
 * HTTP Range requests that `<video>` uses to start and seek, so playback
 * works in Safari (which insists on them) and Chrome.
 */
export function inlineMediaResponse(request: Request, body: Uint8Array<ArrayBuffer>, mimeType: string, name: string): Response {
  const total = body.byteLength;
  const headers: Record<string, string> = {
    "Content-Type": mimeType,
    "Content-Disposition": `inline; filename*=UTF-8''${encodeURIComponent(name)}`,
    "Accept-Ranges": "bytes",
    "Cache-Control": "private, max-age=300",
    "X-Content-Type-Options": "nosniff",
  };
  const range = request.headers.get("range");
  if (!range) return new Response(body, { headers: { ...headers, "Content-Length": String(total) } });
  const match = /^bytes=(\d*)-(\d*)$/.exec(range.trim());
  const refuse = () => new Response(null, { status: 416, headers: { ...headers, "Content-Range": `bytes */${total}` } });
  if (!match || (!match[1] && !match[2])) return refuse();
  const start = match[1] ? Number(match[1]) : Math.max(0, total - Number(match[2]));
  const end = match[1] && match[2] ? Math.min(total - 1, Number(match[2])) : total - 1;
  if (!Number.isFinite(start) || !Number.isFinite(end) || start < 0 || start > end || start >= total) return refuse();
  const slice = body.subarray(start, end + 1);
  return new Response(slice, {
    status: 206,
    headers: { ...headers, "Content-Range": `bytes ${start}-${end}/${total}`, "Content-Length": String(slice.byteLength) },
  });
}
