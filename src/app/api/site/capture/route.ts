import { connection } from "next/server";
import { requireFeature } from "@/lib/billing/plan";
import { handle, readJson } from "@/lib/http";
import { finishCapture, forgetCaptureDoc, getCaptureDoc, startCapture } from "@/lib/siteCapture";

/**
 * Your website capture in your account (see lib/siteCapture.ts). POST says
 * where to send its images, PUT records it once they're there.
 */
export const GET = handle(async () => {
  await connection();
  return Response.json({ capture: await getCaptureDoc() });
});

/** Says where to upload the capture's images (straight to storage). */
export const POST = handle(async (request: Request) => {
  await requireFeature("siteMatch");
  return Response.json(await startCapture(await readJson(request)));
});

/** Records the capture once its images are there. */
export const PUT = handle(async (request: Request) => Response.json({ capture: await finishCapture(await readJson(request)) }));

/** Forgets the capture and its images. */
export const DELETE = handle(async () => {
  await forgetCaptureDoc();
  return Response.json({ ok: true });
});
