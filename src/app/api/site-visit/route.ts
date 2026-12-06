import { recordSiteVisit } from "@/lib/analytics";
import { checkBodySize, handle, readJson } from "@/lib/http";
import { publicKey, visitorCode } from "@/lib/publicLimits";

/**
 * Counts a view of the landing page (lib/analytics.ts). Sent once per page
 * load by components/landing/CountVisit.tsx, never with Do Not Track or
 * Global Privacy Control. Only today's count of different visitors is kept.
 */
export const POST = handle(
  async (request: Request) => {
    checkBodySize(request, 256, "Too much to send.");
    const body = await readJson(request);
    if (body.kind === "view") await recordSiteVisit(request, visitorCode(request, publicKey() ?? "no-key"), "view");
    return new Response(null, { status: 204 });
  },
  { signedOut: true },
);
