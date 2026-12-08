/**
 * Shrinks a photo before it is sent to the AI. Server only.
 *
 * Why: Claude charges for a photo by its size, and the app sends up to 12
 * photos with every draft. Photos are stored at about 2,048 px, which Claude
 * scales to about 1,568 px (around 2,200 tokens each). Captions don't need
 * that much detail: at 1,092 px a photo costs about 1,100 tokens, half as
 * much, and the model still sees faces, places, light and color clearly.
 *
 * The stored photo is never touched; this makes a throwaway copy for the
 * request. The copy is the same bytes every time for the same photo, which
 * also lets prompt caching reuse it (see anthropic.ts).
 *
 * If shrinking fails (sharp missing on a machine, an odd file), the original
 * bytes are sent, so a draft never fails because of this.
 */

/** Long edge, in pixels, of a photo as the AI sees it. */
export const AI_PHOTO_EDGE = 1092;
const QUALITY = 82;

export interface ShrunkPhoto {
  bytes: Buffer;
  mimeType: string;
}

export async function shrinkForAI(bytes: Buffer, mimeType: string): Promise<ShrunkPhoto> {
  try {
    const sharp = (await import("sharp")).default;
    const out = await sharp(bytes, { failOn: "none" })
      .rotate()
      .resize({ width: AI_PHOTO_EDGE, height: AI_PHOTO_EDGE, fit: "inside", withoutEnlargement: true })
      .jpeg({ quality: QUALITY, mozjpeg: true })
      .toBuffer();
    // A tiny photo can grow when re-encoded: keep whichever is smaller.
    return out.length < bytes.length ? { bytes: out, mimeType: "image/jpeg" } : { bytes, mimeType };
  } catch {
    return { bytes, mimeType };
  }
}
