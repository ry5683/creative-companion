import { getDemoProvider } from "@/lib/ai/provider";
import { recordSiteVisit } from "@/lib/analytics";
import { runDemo } from "@/lib/demo";
import { checkBodySize, handle, readJson } from "@/lib/http";
import { currentGate, publicKey, visitorCode } from "@/lib/publicLimits";

/** The demo's one AI call is short; this is room, not a target. */
export const maxDuration = 30;

/**
 * The landing page's demo (see lib/demo.ts). Open to signed-out visitors,
 * limited per visitor and per day in lib/publicLimits.ts. The pasted text
 * is used for one call and never stored or logged.
 */
export const POST = handle(
  async (request: Request) => {
    checkBodySize(request, 8 * 1024, "That's a lot. Paste one caption or paragraph.");
    const body = await readJson(request);
    const visitor = visitorCode(request, publicKey() ?? "no-key");
    const result = await runDemo(body, visitor, { gate: currentGate(), provider: getDemoProvider });
    // Counted for the funnel, except bots (the hidden field filled in).
    if (!body.website) await recordSiteVisit(request, visitor, "demo");
    return Response.json(result, { headers: { "Cache-Control": "no-store" } });
  },
  { signedOut: true },
);
