import { deflateRawSync } from "node:zlib";
import type { LookupFunction } from "node:net";
import { describe, expect, it } from "vitest";
import { galleryTitle, readGalleryLink, readSavedGallery, serviceOf, spreadPick, titleFromPath } from "@/lib/gallery";
import { previewGallery } from "@/lib/galleryServer";
import { createShoot } from "@/lib/newShoot";
import { photosFromZip, readZip } from "@/lib/zip";
import { useTempDataDir } from "./helpers";

const asBlob = (parts: Buffer[]) => new Blob([new Uint8Array(Buffer.concat(parts))]);

/* A small ZIP writer for the tests: stored or deflated entries, optionally written the ZIP64 way. */
function makeZip(files: { name: string; data: Buffer; deflate?: boolean; locked?: boolean }[], zip64 = false): Blob {
  const parts: Buffer[] = [];
  const central: Buffer[] = [];
  let offset = 0;
  for (const f of files) {
    const packed = f.deflate ? deflateRawSync(f.data) : f.data;
    const name = Buffer.from(f.name);
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(f.locked ? 1 : 0, 6);
    local.writeUInt16LE(f.deflate ? 8 : 0, 8);
    local.writeUInt32LE(packed.length, 18);
    local.writeUInt32LE(f.data.length, 22);
    local.writeUInt16LE(name.length, 26);
    const extra = Buffer.alloc(zip64 ? 28 : 0);
    if (zip64) {
      extra.writeUInt16LE(0x0001, 0);
      extra.writeUInt16LE(24, 2);
      extra.writeBigUInt64LE(BigInt(f.data.length), 4);
      extra.writeBigUInt64LE(BigInt(packed.length), 12);
      extra.writeBigUInt64LE(BigInt(offset), 20);
    }
    const head = Buffer.alloc(46);
    head.writeUInt32LE(0x02014b50, 0);
    head.writeUInt16LE(f.locked ? 1 : 0, 8);
    head.writeUInt16LE(f.deflate ? 8 : 0, 10);
    head.writeUInt32LE(zip64 ? 0xffffffff : packed.length, 20);
    head.writeUInt32LE(zip64 ? 0xffffffff : f.data.length, 24);
    head.writeUInt16LE(name.length, 28);
    head.writeUInt16LE(extra.length, 30);
    head.writeUInt32LE(zip64 ? 0xffffffff : offset, 42);
    central.push(head, name, extra);
    parts.push(local, name, packed);
    offset += local.length + name.length + packed.length;
  }
  const dir = Buffer.concat(central);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(zip64 ? 0xffff : files.length, 10);
  end.writeUInt32LE(zip64 ? 0xffffffff : dir.length, 12);
  end.writeUInt32LE(zip64 ? 0xffffffff : offset, 16);
  if (!zip64) return asBlob([...parts, dir, end]);
  const record = Buffer.alloc(56);
  record.writeUInt32LE(0x06064b50, 0);
  record.writeBigUInt64LE(BigInt(44), 4);
  record.writeBigUInt64LE(BigInt(files.length), 24);
  record.writeBigUInt64LE(BigInt(files.length), 32);
  record.writeBigUInt64LE(BigInt(dir.length), 40);
  record.writeBigUInt64LE(BigInt(offset), 48);
  const locator = Buffer.alloc(20);
  locator.writeUInt32LE(0x07064b50, 0);
  locator.writeBigUInt64LE(BigInt(offset + dir.length), 8);
  return asBlob([...parts, dir, record, locator, end]);
}

const jpeg = (n: number) => Buffer.from(`fake jpeg ${n} `.repeat(20));

describe("gallery links", () => {
  it("knows the services by their address, and nothing else by look-alikes", () => {
    expect(serviceOf("brightstudio.pixieset.com")).toBe("pixieset");
    expect(serviceOf("brightstudio.pic-time.com")).toBe("pictime");
    expect(serviceOf("brightstudio.shootproof.com")).toBe("shootproof");
    expect(serviceOf("pixieset.com.evil.example")).toBe("other");
    expect(serviceOf("notpixieset.com")).toBe("other");
  });

  it("reads a pasted link: adds https, drops the login and anchor, refuses non-links", () => {
    expect(readGalleryLink("brightstudio.pixieset.com/sarahandtom/")?.url.toString()).toBe("https://brightstudio.pixieset.com/sarahandtom/");
    expect(readGalleryLink("http://x.pic-time.com/-sarah#top")?.url.toString()).toBe("https://x.pic-time.com/-sarah");
    expect(readGalleryLink("https://me:secret@x.pixieset.com/a")).toBeNull();
    expect(readGalleryLink("javascript:alert(1)")).toBeNull();
    expect(readGalleryLink("ftp://x.pixieset.com/a")).toBeNull();
    expect(readGalleryLink("not a link")).toBeNull();
    expect(readGalleryLink("localhost")).toBeNull();
    expect(readGalleryLink(42)).toBeNull();
  });

  it("takes the studio's name off the gallery's title", () => {
    expect(galleryTitle("Sarah & Tom | Bright Studio", "Bright Studio")).toBe("Sarah & Tom");
    expect(galleryTitle("Bright Studio - Sarah & Tom", "Bright Studio")).toBe("Sarah & Tom");
    expect(galleryTitle("Sarah & Tom", null)).toBe("Sarah & Tom");
    expect(galleryTitle("Pixieset", null)).toBe("");
  });

  it("names it from the link when the page can't be read", () => {
    expect(titleFromPath(new URL("https://x.pixieset.com/sarahandtom-wedding/"))).toBe("Sarahandtom Wedding");
    expect(titleFromPath(new URL("https://x.pic-time.com/-sarah-tom/gallery"))).toBe("Sarah Tom");
    expect(titleFromPath(new URL("https://x.shootproof.com/gallery/21871234/"))).toBe("");
  });

  it("previews a private page from its link alone, without reaching inside", async () => {
    const refuse: LookupFunction = (_h, _o, callback) => callback(Object.assign(new Error("nope"), { code: "ENOTFOUND" }), "", 4);
    const preview = await previewGallery("brightstudio.pixieset.com/sarahandtom", { lookup: refuse });
    expect(preview).toMatchObject({ service: "pixieset", serviceName: "Pixieset", title: "Sarahandtom", read: false });
    expect(preview.download).toMatch(/download/i);
    await expect(previewGallery("nonsense")).rejects.toMatchObject({ status: 400 });
  });

  it("keeps only a clean link on the shoot", () => {
    expect(readSavedGallery({ url: "x.pixieset.com/a", title: "<b>Hi</b>" })).toEqual({ url: "https://x.pixieset.com/a", service: "pixieset", title: "bHi/b" });
    expect(readSavedGallery({ url: "javascript:x" })).toBeUndefined();
  });

  describe("on a new shoot", () => {
    useTempDataDir();
    it("is saved with the shoot it started", async () => {
      const project = await createShoot({ name: "Sarah & Tom", gallery: { url: "x.pic-time.com/-sarah", title: "Sarah & Tom" } });
      expect(project.gallery).toEqual({ url: "https://x.pic-time.com/-sarah", service: "pictime", title: "Sarah & Tom" });
    });
  });
});

describe("photos from a gallery ZIP", () => {
  it("lists entries, unpacks stored and deflated ones, skips folders and locked ones", async () => {
    const zip = makeZip([
      { name: "Gallery/", data: Buffer.alloc(0) },
      { name: "Gallery/IMG_1.jpg", data: jpeg(1) },
      { name: "Gallery/IMG_2.jpg", data: jpeg(2), deflate: true },
      { name: "Gallery/secret.jpg", data: jpeg(3), locked: true },
    ]);
    const entries = await readZip(zip);
    expect(entries.map((e) => e.name)).toEqual(["Gallery/IMG_1.jpg", "Gallery/IMG_2.jpg"]);
    expect(Buffer.from(await (await entries[1].open()).arrayBuffer()).equals(jpeg(2))).toBe(true);
  });

  it("reads big (ZIP64) files the same way", async () => {
    const entries = await readZip(makeZip([{ name: "a.jpg", data: jpeg(1), deflate: true }], true));
    expect(entries).toHaveLength(1);
    expect(Buffer.from(await (await entries[0].open()).arrayBuffer()).equals(jpeg(1))).toBe(true);
  });

  it("takes photos in the gallery's order, spread from first to last when there are many", async () => {
    const files = Array.from({ length: 30 }, (_, i) => ({ name: `IMG_${i + 1}.JPG`, data: jpeg(i + 1), deflate: true }));
    const zip = makeZip([...files, { name: "__MACOSX/._IMG_1.JPG", data: jpeg(0) }, { name: "notes.txt", data: Buffer.from("hi") }]);
    const { files: taken, total } = await photosFromZip(zip, 4);
    expect(total).toBe(30);
    expect(taken.map((f) => f.name)).toEqual(["IMG_1.JPG", "IMG_11.JPG", "IMG_20.JPG", "IMG_30.JPG"]);
    expect(taken[0].type).toBe("image/jpeg");
  });

  it("says plainly when a file isn't a ZIP", async () => {
    await expect(readZip(new Blob(["hello"]))).rejects.toThrow(/isn't a ZIP/);
  });

  it("spreads evenly and keeps short lists whole", () => {
    expect(spreadPick([1, 2, 3], 5)).toEqual([1, 2, 3]);
    expect(spreadPick([1, 2, 3, 4, 5], 3)).toEqual([1, 3, 5]);
    expect(spreadPick([1, 2], 0)).toEqual([]);
  });
});
