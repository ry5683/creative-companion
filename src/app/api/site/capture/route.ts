import { connection } from "next/server";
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

export const POST = handle(async (request: Request) => Response.json(await startCapture(await readJson(request))));

export const PUT = handle(async (request: Request) => Response.json({ capture: await finishCapture(await readJson(request)) }));

export const DELETE = handle(async () => {
  await forgetCaptureDoc();
  return Response.json({ ok: true });
});
