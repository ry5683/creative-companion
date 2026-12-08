import sharp from "sharp";
import { describe, expect, it } from "vitest";
import { AI_PHOTO_EDGE, shrinkForAI } from "@/lib/ai/shrink";

describe("photos for the AI", () => {
  it("sends a smaller copy of a big photo, the same every time", async () => {
    const big = await sharp({ create: { width: 2048, height: 1365, channels: 3, background: { r: 200, g: 120, b: 60 } } })
      .jpeg({ quality: 95 })
      .toBuffer();
    const a = await shrinkForAI(big, "image/jpeg");
    const meta = await sharp(a.bytes).metadata();
    expect(Math.max(meta.width ?? 0, meta.height ?? 0)).toBe(AI_PHOTO_EDGE);
    expect(a.mimeType).toBe("image/jpeg");
    const b = await shrinkForAI(big, "image/jpeg");
    expect(b.bytes.equals(a.bytes)).toBe(true);
  });

  it("leaves a small photo alone, and sends the original if it can't be read", async () => {
    const small = await sharp({ create: { width: 400, height: 300, channels: 3, background: "#123456" } }).png().toBuffer();
    expect((await shrinkForAI(small, "image/png")).bytes.length).toBeLessThanOrEqual(small.length);
    const junk = Buffer.from("not a photo");
    expect(await shrinkForAI(junk, "image/webp")).toEqual({ bytes: junk, mimeType: "image/webp" });
  });
});
