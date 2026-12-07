import { describe, expect, it } from "vitest";
import { hasHeicBytes, isHeic, unreadablePhoto } from "@/lib/client";

const file = (name: string, type: string) => Object.assign(new Blob([], { type }), { name });

describe("photos the browser can't open", () => {
  it("recognises iPhone photos by type or by name", () => {
    expect(isHeic(file("IMG_0001.HEIC", ""))).toBe(true);
    expect(isHeic(file("a.jpg", "image/heif"))).toBe(true);
    expect(isHeic(file("a.jpg", "image/jpeg"))).toBe(false);
  });

  it("detects HEIC container bytes even when named .jpeg", async () => {
    const heicHeader = new Uint8Array([0, 0, 0, 24, 0x66, 0x74, 0x79, 0x70, 0x68, 0x65, 0x69, 0x63, 0, 0, 0, 0]);
    expect(await hasHeicBytes(new Blob([heicHeader], { type: "image/jpeg" }))).toBe(true);
    expect(await hasHeicBytes(new Blob([new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0, 16, 0x4a, 0x46, 0x49, 0x46, 0, 1])], { type: "image/jpeg" }))).toBe(false);
  });

  it("says what to do instead, in plain words", () => {
    expect(unreadablePhoto(file("IMG_0001.HEIC", "image/heic"))).toMatch(/iPhone photo.*Safari.*JPEG/);
    expect(unreadablePhoto(file("IMG_0278.jpeg", "image/jpeg"), true)).toMatch(/iPhone photo.*Safari.*JPEG/);
    expect(unreadablePhoto(file("scan.tiff", "image/tiff"))).toMatch(/"scan.tiff" could not be opened/);
  });
});
