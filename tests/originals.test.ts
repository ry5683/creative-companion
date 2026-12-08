import { readdir } from "node:fs/promises";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { GET as getOriginal, PATCH as finishRoute, POST as startRoute } from "@/app/api/projects/[id]/photos/[photoId]/original/route";
import { GET as getPhoto } from "@/app/api/projects/[id]/photos/[photoId]/route";
import { PUT as localUpload } from "@/app/api/uploads/local/route";
import { orientationMatrix } from "@/lib/client";
import { findRawPreview, isRaw } from "@/lib/rawPreview";
import { addPhoto, createProject, deleteProject, finishOriginal, getProject, removePhoto, startOriginal } from "@/lib/store";
import { dataDir } from "@/lib/storage";
import { checkLocalUpload, localUploadUrl, originalType } from "@/lib/uploads";
import { PHOTO_BYTES, useTempDataDir } from "./helpers";

const BASE = "http://localhost:3000";
const headers = { host: "localhost:3000" };
const json = (method: string, body: unknown) =>
  new Request(`${BASE}/api/x`, { method, headers: { ...headers, "content-type": "application/json" }, body: JSON.stringify(body) });
const ctx = (id: string, photoId: string) => ({ params: Promise.resolve({ id, photoId }) });

async function shootWithPhoto() {
  const project = await createProject("Originals");
  const added = await addPhoto(project.id, { bytes: PHOTO_BYTES, mimeType: "image/jpeg", originalName: "a.jpg" });
  return { id: project.id, photoId: added.photos[0].id };
}

/** Plays the browser's part: ask where to send it, send it, say it's there. */
async function keep(id: string, photoId: string, name: string, type: string, bytes: Buffer) {
  const started = await startRoute(json("POST", { name, type, size: bytes.length }), ctx(id, photoId));
  expect(started.status).toBe(200);
  const { target, mimeType } = (await started.json()) as { target: { url: string; headers: Record<string, string> }; mimeType: string };
  const put = await localUpload(
    new Request(new URL(target.url, BASE), { method: "PUT", headers: { ...headers, ...target.headers }, body: new Uint8Array(bytes) }),
  );
  expect(put.status).toBe(200);
  return finishRoute(json("PATCH", { name, type: mimeType }), ctx(id, photoId));
}

describe("originals", () => {
  useTempDataDir();

  const display = async (id: string, photoId: string) =>
    Buffer.from(await (await getPhoto(new Request(`${BASE}/api/x?size=display`, { headers }), ctx(id, photoId))).arrayBuffer());

  it("shows the previews the original when the browser can show it, else the working copy", async () => {
    // A JPEG original: full quality in the previews.
    const jpeg = await shootWithPhoto();
    const camera = Buffer.from("full size camera jpeg");
    await keep(jpeg.id, jpeg.photoId, "DSC_0001.jpg", "image/jpeg", camera);
    expect(await display(jpeg.id, jpeg.photoId)).toEqual(camera);

    // HEIC and RAW can't be shown by most browsers: the working copy instead.
    const heic = await shootWithPhoto();
    await keep(heic.id, heic.photoId, "IMG_0001.HEIC", "image/heic", Buffer.from("heic bytes"));
    expect(await display(heic.id, heic.photoId)).toEqual(PHOTO_BYTES);

    // No original at all: the working copy.
    const plain = await shootWithPhoto();
    expect(await display(plain.id, plain.photoId)).toEqual(PHOTO_BYTES);
  });

  it("keeps a DNG untouched beside the working copy, and downloads it under its own name", async () => {
    const { id, photoId } = await shootWithPhoto();
    const raw = Buffer.from("II*\0 pretend raw bytes");
    const done = await keep(id, photoId, "IMG_0042.DNG", "", raw);
    expect(done.status).toBe(200);
    const photo = (await getProject(id)).photos[0];
    expect(photo.original).toEqual({ mimeType: "image/x-adobe-dng", bytes: raw.length, name: "IMG_0042.DNG" });
    const download = await getOriginal(new Request(`${BASE}/api/x`, { headers }), ctx(id, photoId));
    expect(Buffer.from(await download.arrayBuffer())).toEqual(raw);
    expect(download.headers.get("content-disposition")).toContain("IMG_0042.DNG");
    expect(download.headers.get("content-disposition")).toMatch(/^attachment/);
  });

  it("refuses types it doesn't keep, empty or absurd sizes, and photos that aren't there", async () => {
    const { id, photoId } = await shootWithPhoto();
    await expect(startOriginal(id, photoId, { name: "a.pdf", type: "application/pdf", size: 10 })).rejects.toMatchObject({ status: 400 });
    await expect(startOriginal(id, photoId, { name: "a.html", type: "", size: 10 })).rejects.toMatchObject({ status: 400 });
    await expect(startOriginal(id, photoId, { name: "a.jpg", type: "image/jpeg", size: 0 })).rejects.toMatchObject({ status: 400 });
    await expect(startOriginal(id, photoId, { name: "a.jpg", type: "image/jpeg", size: 6e9 })).rejects.toMatchObject({ status: 413 });
    await expect(
      startOriginal(id, "00000000-0000-4000-8000-000000000000", { name: "a.jpg", type: "image/jpeg", size: 1 }),
    ).rejects.toMatchObject({ status: 404 });
  });

  it("records nothing until the file has arrived", async () => {
    const { id, photoId } = await shootWithPhoto();
    await startOriginal(id, photoId, { name: "a.heic", type: "image/heic", size: 5 });
    await expect(finishOriginal(id, photoId, { name: "a.heic", type: "image/heic" })).rejects.toMatchObject({ status: 400 });
    expect((await getProject(id)).photos[0].original).toBeUndefined();
  });

  it("removes the original with its photo, and with its shoot", async () => {
    const { id, photoId } = await shootWithPhoto();
    await keep(id, photoId, "a.png", "image/png", Buffer.from("png-ish"));
    const folder = path.join(dataDir(), "uploads", id);
    expect((await readdir(folder)).some((f) => f.includes("-original."))).toBe(true);
    await removePhoto(id, photoId);
    expect((await readdir(folder)).some((f) => f.includes("-original."))).toBe(false);

    const second = await shootWithPhoto();
    await keep(second.id, second.photoId, "b.jpg", "image/jpeg", Buffer.from("jpeg-ish"));
    await deleteProject(second.id);
    await expect(readdir(path.join(dataDir(), "uploads", second.id))).rejects.toThrow();
  });

  it("replaces an earlier original of another type instead of keeping both", async () => {
    const { id, photoId } = await shootWithPhoto();
    await keep(id, photoId, "a.png", "image/png", Buffer.from("one"));
    await keep(id, photoId, "a.dng", "image/x-adobe-dng", Buffer.from("two!"));
    const files = (await readdir(path.join(dataDir(), "uploads", id))).filter((f) => f.includes("-original."));
    expect(files).toEqual([`${photoId}-original.dng`]);
  });

  it("keeps camera and smartphone videos untouched as originals and streams them inline with Range support", async () => {
    const { id, photoId } = await shootWithPhoto();
    const videoBytes = Buffer.from("ftypmp42pretendvideobytes");
    const done = await keep(id, photoId, "CLIP_01.MTS", "", videoBytes);
    expect(done.status).toBe(200);
    const photo = (await getProject(id)).photos[0];
    expect(photo.mediaKind).toBe("video");
    expect(photo.original).toEqual({ mimeType: "video/mp2t", bytes: videoBytes.length, name: "CLIP_01.MTS" });

    const inline = await getOriginal(new Request(`${BASE}/api/x?inline=1`, { headers }), ctx(id, photoId));
    expect(inline.status).toBe(200);
    expect(inline.headers.get("content-disposition")).toMatch(/^inline/);
    expect(inline.headers.get("accept-ranges")).toBe("bytes");
    expect(Buffer.from(await inline.arrayBuffer())).toEqual(videoBytes);

    const partial = await getOriginal(
      new Request(`${BASE}/api/x?inline=1`, { headers: { ...headers, range: "bytes=0-7" } }),
      ctx(id, photoId),
    );
    expect(partial.status).toBe(206);
    expect(partial.headers.get("content-range")).toBe(`bytes 0-7/${videoBytes.length}`);
    expect(Buffer.from(await partial.arrayBuffer())).toEqual(videoBytes.subarray(0, 8));
  });
});

describe("local upload links", () => {
  useTempDataDir();

  it("work for one key and one type, and only until they expire", () => {
    const url = new URL(localUploadUrl("uploads/p/a.jpg", "image/jpeg", 1_000), BASE);
    expect(checkLocalUpload(url, 2_000)).toEqual({ key: "uploads/p/a.jpg", mimeType: "image/jpeg" });
    const other = new URL(url);
    other.searchParams.set("key", "projects/x.json");
    expect(() => checkLocalUpload(other, 2_000)).toThrow(/not valid/);
    const retyped = new URL(url);
    retyped.searchParams.set("type", "text/html");
    expect(() => checkLocalUpload(retyped, 2_000)).toThrow(/not valid/);
    expect(() => checkLocalUpload(url, 1_000 + 11 * 60 * 1000)).toThrow(/expired/);
  });

  it("refuse a body whose type differs from the link's", async () => {
    const url = new URL(localUploadUrl("uploads/p/a.jpg", "image/jpeg"), BASE);
    const res = await localUpload(new Request(url, { method: "PUT", headers: { ...headers, "content-type": "text/html" }, body: "<script>" }));
    expect(res.status).toBe(400);
  });
});

describe("what kind of original a file is", () => {
  it("goes by type, and by name when the browser sends none", () => {
    expect(originalType("x.jpg", "image/jpeg")).toBe("image/jpeg");
    expect(originalType("IMG_1.HEIC", "")).toBe("image/heic");
    expect(originalType("shot.dng", "application/octet-stream")).toBe("image/x-adobe-dng");
    expect(originalType("shot.dng", "image/dng")).toBe("image/x-adobe-dng");
    expect(originalType("page.html", "")).toBeNull();
    // A type that's sent but not kept isn't overruled by the name.
    expect(originalType("evil.jpg", "text/html")).toBeNull();
    expect(isRaw({ name: "a.DNG", type: "" })).toBe(true);
    expect(isRaw({ name: "a.jpg", type: "image/jpeg" })).toBe(false);
    expect(originalType("clip.mts", "")).toBe("video/mp2t");
    expect(originalType("cam.mxf", "application/octet-stream")).toBe("application/mxf");
    expect(originalType("phone.mov", "video/quicktime")).toBe("video/quicktime");
    expect(originalType("insta.insv", "")).toBe("video/mp4");
    expect(originalType("rawcam.mkv", "video/x-matroska")).toBe("video/x-matroska");
  });
});

/** A little-endian TIFF: IFD0 (orientation 6, a 1-strip RAW, one SubIFD) and a SubIFD holding a JPEG preview. */
function fakeDng(preview: number[], rawJpegMarker = 0xc0): ArrayBuffer {
  const bytes: number[] = [];
  const u16 = (v: number) => bytes.push(v & 255, (v >> 8) & 255);
  const u32 = (v: number) => bytes.push(v & 255, (v >> 8) & 255, (v >> 16) & 255, (v >>> 24) & 255);
  const entry = (tag: number, type: number, count: number, value: number) => {
    u16(tag); u16(type); u32(count);
    if (type === 3 && count === 1) { u16(value); u16(0); } else u32(value);
  };
  const raw = [0xff, 0xd8, 0xff, rawJpegMarker, 0, 2, 0xff, 0xd9];
  // Header (8) + IFD0 (2 + 5*12 + 4 = 66) + SubIFD (2 + 4*12 + 4 = 54) = 128, then the data.
  const rawAt = 128, previewAt = rawAt + raw.length;
  bytes.push(0x49, 0x49); u16(42); u32(8);
  u16(5);
  entry(254, 4, 1, 0); entry(259, 3, 1, 7); entry(273, 4, 1, rawAt); entry(274, 3, 1, 6); entry(279, 4, 1, raw.length);
  u32(0);
  // The SubIFD is reached through tag 330 below, so patch it into IFD0 by rewriting the first entry.
  const sub = bytes.length;
  u16(4);
  entry(254, 4, 1, 1); entry(259, 3, 1, 7); entry(273, 4, 1, previewAt); entry(279, 4, 1, preview.length);
  u32(0);
  bytes.push(...raw, ...preview);
  const out = new Uint8Array(bytes);
  // Turn IFD0's NewSubFileType entry into SubIFDs -> sub.
  const v = new DataView(out.buffer);
  v.setUint16(10, 330, true); v.setUint16(12, 4, true); v.setUint32(14, 1, true); v.setUint32(18, sub, true);
  return out.buffer;
}

describe("DNG previews", () => {
  const jpeg = [0xff, 0xd8, 0xff, 0xc0, 0, 2, 1, 2, 3, 4, 0xff, 0xd9];

  it("finds the JPEG preview and the camera's orientation", () => {
    expect(findRawPreview(fakeDng(jpeg))).toEqual({ offset: 136, length: jpeg.length, orientation: 6 });
  });

  it("finds nothing in a file that isn't a TIFF, or whose only JPEG is lossless RAW data", () => {
    expect(findRawPreview(new Uint8Array([1, 2, 3, 4, 5, 6, 7, 8, 9]).buffer)).toBeNull();
    const lossless = [0xff, 0xd8, 0xff, 0xc3, 0, 2, 0xff, 0xd9];
    expect(findRawPreview(fakeDng(lossless))).toBeNull();
  });

  it("turns a sideways photo upright", () => {
    expect(orientationMatrix(6, 40, 30)).toEqual([0, 1, -1, 0, 30, 0]);
    expect(orientationMatrix(1, 40, 30)).toEqual([1, 0, 0, 1, 0, 0]);
  });
});
