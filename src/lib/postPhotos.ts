"use client";

import { api, jsonRequest, resizeImage, sendDirect } from "./client";
import { framedFiles } from "./shareToApp";
import type { PhotoFocus } from "./types";

/**
 * Photos for a post the app keeps on the calendar: cropped in the browser
 * exactly as previewed, made small enough for every platform, and uploaded
 * once next to the shoot's photos (uploads/<shoot>/out/). Used by "Post it
 * for me" and by the week planner.
 */

/** Bluesky takes images up to 1 MB; every other platform takes more, so one size fits all. */
const MAX_BYTES = 950_000;

/** Crops each photo as previewed, then shrinks it to 2048 px and under 1 MB. */
export async function preparePhotos(photos: { url: string; focus?: PhotoFocus }[], ratio: number | null): Promise<Blob[]> {
  const framed = await framedFiles(photos, ratio);
  const out: Blob[] = [];
  for (const file of framed) {
    let blob: Blob = file;
    for (const [edge, quality] of [
      [2048, 0.86],
      [2048, 0.75],
      [1600, 0.75],
      [1280, 0.7],
    ] as const) {
      blob = await resizeImage(file, edge, quality);
      if (blob.size <= MAX_BYTES) break;
    }
    out.push(blob);
  }
  return out;
}

/** Prepares and uploads a post's photos. Returns the stored keys, in order. */
export async function uploadPostPhotos(projectId: string, photos: { url: string; focus?: PhotoFocus }[], ratio: number | null): Promise<string[]> {
  if (photos.length === 0) return [];
  const blobs = await preparePhotos(photos, ratio);
  const { photos: targets } = await api<{ photos: { key: string; target: { url: string; headers: Record<string, string> } }[] }>(
    "/api/schedule/photos",
    jsonRequest("POST", { projectId, count: blobs.length }),
  );
  for (const [i, blob] of blobs.entries()) await sendDirect(targets[i].target, blob);
  return targets.map((t) => t.key);
}
