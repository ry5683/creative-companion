/*
 * Receives a photo for a shoot. The New shoot page and an open shoot send photos
 * here, already made smaller by lib/client.ts, and addPhoto() in lib/store.ts
 * saves them. "Photos won't add" with a [server error] in the log points here.
 */

import { badRequest } from "@/lib/errors";
import { handle, readForm } from "@/lib/http";
import { MAX_PHOTO_BYTES, MAX_THUMB_BYTES, addPhoto } from "@/lib/store";
import { refuseOnSample } from "@/lib/sampleShoot";

type Context = { params: Promise<{ id: string }> };

/**
 * Adds a photo to a shoot: the resized copy shown in the app, with an optional thumbnail.
 * Used by the browser and by the Lightroom plugin.
 */
export const POST = handle(async (request: Request, { params }: Context) => {
  const { id } = await params;
  // The photo, its optional thumbnail, and a little room for the form around them.
  const form = await readForm(
    request,
    MAX_PHOTO_BYTES + MAX_THUMB_BYTES + 64 * 1024,
    "That photo is too large. Photos can be up to 5 MB.",
  );
  await refuseOnSample(id);
  const file = form.get("photo");
  if (!(file instanceof File)) throw badRequest("No photo was attached.");
  const thumb = form.get("thumb");
  // Sent by the Lightroom plugin, so the same photo is never added twice.
  const lrId = form.get("lrId");
  const mediaKind = form.get("mediaKind") === "video" ? "video" : undefined;
  const rawDuration = Number(form.get("durationSeconds"));
  const durationSeconds = Number.isFinite(rawDuration) && rawDuration > 0 ? rawDuration : undefined;
  const project = await addPhoto(
    id,
    {
      bytes: Buffer.from(await file.arrayBuffer()),
      mimeType: file.type,
      originalName: file.name || "photo",
    },
    thumb instanceof File ? { bytes: Buffer.from(await thumb.arrayBuffer()), mimeType: thumb.type } : undefined,
    typeof lrId === "string" && lrId ? lrId : undefined,
    mediaKind || durationSeconds ? { mediaKind, durationSeconds } : undefined,
  );
  return Response.json({ project }, { status: 201 });
});
