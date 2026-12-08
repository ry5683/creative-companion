import { isHeic, unreadablePhoto } from "./client";

/** A square crop of a photo, at most 512 px, as a JPEG data URL. */
export async function avatarFrom(file: File): Promise<string> {
  if (isHeic(file)) throw new Error(unreadablePhoto(file));
  const bitmap = await createImageBitmap(file).catch(() => {
    throw new Error(unreadablePhoto(file));
  });
  const m = Math.min(bitmap.width, bitmap.height);
  const n = Math.min(512, m);
  const c = document.createElement("canvas");
  c.width = c.height = n;
  const x = c.getContext("2d");
  if (!x) throw new Error("This browser can't crop photos.");
  x.imageSmoothingQuality = "high";
  x.drawImage(bitmap, (bitmap.width - m) / 2, (bitmap.height - m) / 2, m, m, 0, 0, n, n);
  return c.toDataURL("image/jpeg", 0.9);
}
