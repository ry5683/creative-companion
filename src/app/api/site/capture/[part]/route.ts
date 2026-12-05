import { handle } from "@/lib/http";
import { readCapturePart } from "@/lib/siteCapture";

type Context = { params: Promise<{ part: string }> };

/** One image of your kept website capture. */
export const GET = handle(async (_request: Request, { params }: Context) => {
  const { part } = await params;
  const found = await readCapturePart(part);
  if ("link" in found) return Response.redirect(found.link, 302);
  return new Response(new Uint8Array(found.bytes), {
    headers: {
      "Content-Type": found.type,
      "Cache-Control": "private, no-store",
      "Content-Security-Policy": "default-src 'none'; sandbox",
      "X-Content-Type-Options": "nosniff",
    },
  });
});
