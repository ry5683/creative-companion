import { describe, expect, it } from "vitest";
import { isHeic, unreadablePhoto } from "@/lib/client";

const file = (name: string, type: string) => Object.assign(new Blob([], { type }), { name });

describe("photos the browser can't open", () => {
  it("recognises iPhone photos by type or by name", () => {
    expect(isHeic(file("IMG_0001.HEIC", ""))).toBe(true);
    expect(isHeic(file("a.jpg", "image/heif"))).toBe(true);
    expect(isHeic(file("a.jpg", "image/jpeg"))).toBe(false);
  });

  it("says what to do instead, in plain words", () => {
    expect(unreadablePhoto(file("IMG_0001.HEIC", "image/heic"))).toMatch(/iPhone photo.*Safari.*JPEG/);
    expect(unreadablePhoto(file("scan.tiff", "image/tiff"))).toMatch(/"scan.tiff" could not be opened/);
  });
});
