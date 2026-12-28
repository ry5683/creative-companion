import { execFileSync, spawn } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { readdir } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { GET as playRoute, POST as makeRoute } from "@/app/api/projects/[id]/photos/[photoId]/playable/route";
import { PATCH as finishRoute, POST as startRoute } from "@/app/api/projects/[id]/photos/[photoId]/original/route";
import { PUT as localUpload } from "@/app/api/uploads/local/route";
import { ffmpegBinary, guardedArgs, originalOnDisk, parseVideoFacts, probeVideo, runFfmpeg } from "@/lib/ffmpeg";
import { canCopyPicture, playableArgs } from "@/lib/playableVideo";
import { mediaProblems } from "@/lib/platforms";
import { inlineMediaResponse } from "@/lib/serveMedia";
import { addPhoto, createProject, getProject, removePhoto, updateProject } from "@/lib/store";
import { dataDir } from "@/lib/storage";
import { ORIGINAL_TYPES, isVideoMime } from "@/lib/uploads";
import { PHOTO_BYTES, useTempDataDir } from "./helpers";

// Runs as usual; only watched, to see what ffmpeg is started with.
vi.mock("node:child_process", { spy: true });

const BASE = "http://localhost:3000";
const headers = { host: "localhost:3000" };
const json = (method: string, body: unknown) =>
  new Request(`${BASE}/api/x`, { method, headers: { ...headers, "content-type": "application/json" }, body: JSON.stringify(body) });
const ctx = (id: string, photoId: string) => ({ params: Promise.resolve({ id, photoId }) });

const IPHONE_HDR = `Input #0, mov,mp4,m4a,3gp,3g2,mj2, from 'IMG_0001.MOV':
  Duration: 00:00:12.48, start: 0.000000, bitrate: 13248 kb/s
  Stream #0:0[0x1](und): Video: hevc (Main 10) (hvc1 / 0x31637668), yuv420p10le(tv, bt2020nc/bt2020/arib-std-b67), 3840x2160, 13169 kb/s, 29.98 fps, 30 tbr, 600 tbn (default)
      Side data:
        displaymatrix: rotation of -90.00 degrees
  Stream #0:1[0x2](und): Audio: aac (LC) (mp4a / 0x6134706D), 44100 Hz, stereo, fltp, 160 kb/s (default)
  Stream #0:2[0x3](und): Data: none (mebx / 0x7862656D), 0 kb/s (default)`;

const ANDROID_H264 = `  Duration: 00:01:02.00, start: 0.000000, bitrate: 17000 kb/s
  Stream #0:0[0x1](eng): Video: h264 (High) (avc1 / 0x31637661), yuv420p(tv, bt709, progressive), 1920x1080, 16000 kb/s, 30 fps (default)
  Stream #0:1[0x2](eng): Audio: aac (LC) (mp4a / 0x6134706D), 48000 Hz, stereo, fltp, 256 kb/s (default)`;

describe("reading ffmpeg's description of a video", () => {
  it("spots iPhone HDR HEVC: codec, 10-bit, size, length, sound", () => {
    const facts = parseVideoFacts(IPHONE_HDR);
    expect(facts).toMatchObject({ videoCodec: "hevc", pixelFormat: "yuv420p10le", width: 3840, height: 2160, audioCodec: "aac", hdr: true });
    expect(facts.durationSeconds).toBeCloseTo(12.48);
    expect(canCopyPicture(facts)).toBe(false);
  });

  it("lets plain H.264 through without re-encoding the picture", () => {
    const facts = parseVideoFacts(ANDROID_H264);
    expect(facts).toMatchObject({ videoCodec: "h264", pixelFormat: "yuv420p", hdr: false, durationSeconds: 62 });
    expect(canCopyPicture(facts)).toBe(true);
    const args = playableArgs("in.mp4", "out.mp4", facts);
    expect(args.join(" ")).toContain("-c:v copy");
    expect(args.join(" ")).toContain("-c:a copy");
    expect(args.join(" ")).toContain("+faststart");
  });

  it("converts HEVC to H.264, tones HDR down, and makes sound AAC", () => {
    const hdr = playableArgs("in.mov", "out.mp4", parseVideoFacts(IPHONE_HDR)).join(" ");
    expect(hdr).toContain("libx264");
    expect(hdr).toContain("tonemap");
    expect(hdr).toContain("format=yuv420p");
    const prores = playableArgs("in.mov", "out.mp4", { videoCodec: "prores", pixelFormat: "yuv422p10le", hdr: false, audioCodec: "pcm_s16le" }).join(" ");
    expect(prores).toContain("libx264");
    expect(prores).not.toContain("tonemap");
    expect(prores).toContain("-c:a aac");
    const silent = playableArgs("in.mov", "out.mp4", { videoCodec: "h264", pixelFormat: "yuv420p", hdr: false });
    expect(silent).toContain("-an");
  });
});

describe("serving a video for playing in the page", () => {
  const body = new Uint8Array(Buffer.from("0123456789"));
  const ask = (range?: string) => new Request(`${BASE}/x`, { headers: range ? { range } : {} });

  it("answers ranges as <video> asks for them", async () => {
    const whole = inlineMediaResponse(ask(), body, "video/mp4", "a.mp4");
    expect(whole.status).toBe(200);
    expect(whole.headers.get("accept-ranges")).toBe("bytes");
    const part = inlineMediaResponse(ask("bytes=2-4"), body, "video/mp4", "a.mp4");
    expect(part.status).toBe(206);
    expect(await part.text()).toBe("234");
    expect(part.headers.get("content-range")).toBe("bytes 2-4/10");
    expect(await inlineMediaResponse(ask("bytes=7-"), body, "video/mp4", "a.mp4").text()).toBe("789");
    expect(await inlineMediaResponse(ask("bytes=-3"), body, "video/mp4", "a.mp4").text()).toBe("789");
    expect(inlineMediaResponse(ask("bytes=20-30"), body, "video/mp4", "a.mp4").status).toBe(416);
    expect(inlineMediaResponse(ask("bytes=-"), body, "video/mp4", "a.mp4").status).toBe(416);
  });
});

describe("what each platform takes", () => {
  const photo = { kind: "image" as const };
  const clip = (seconds: number) => ({ kind: "video" as const, seconds });

  it("refuses photos with a video where the platform doesn't mix them", () => {
    expect(mediaProblems("linkedin", [photo, clip(20)])[0]).toMatch(/photos or one video/);
    expect(mediaProblems("bluesky", [photo, clip(20)])[0]).toMatch(/not both/);
    expect(mediaProblems("tiktok", [photo, clip(20)])[0]).toMatch(/not both/);
    expect(mediaProblems("instagram", [photo, clip(20)])).toEqual([]);
    expect(mediaProblems("threads", [photo, clip(20)])).toEqual([]);
    expect(mediaProblems("x", [photo, clip(20)])).toEqual([]);
  });

  it("refuses a second video where one is the most", () => {
    expect(mediaProblems("linkedin", [clip(10), clip(10)])[0]).toMatch(/one video/);
    expect(mediaProblems("facebook", [clip(10), clip(10)])).toEqual([]);
  });

  it("knows Instagram's shorter limit for videos in a carousel", () => {
    expect(mediaProblems("instagram", [clip(90)])).toEqual([]);
    expect(mediaProblems("instagram", [photo, clip(90)])[0]).toMatch(/60 seconds in a post with other photos or videos/);
    expect(mediaProblems("threads", [clip(6 * 60)])[0]).toMatch(/5 minutes/);
  });

  it("has nothing to say about photos alone", () => {
    expect(mediaProblems("linkedin", [photo, photo, photo])).toEqual([]);
  });
});

/** A short iPhone-like clip: HEVC, 10-bit HDR (HLG), in a MOV. */
let clipDir = "";
let hevcClip: Buffer | null = null;
const ffmpeg = ffmpegBinary();

beforeAll(() => {
  if (!ffmpeg) return;
  clipDir = mkdtempSync(path.join(os.tmpdir(), "cc-clip-"));
  const out = path.join(clipDir, "IMG_0001.MOV");
  execFileSync(ffmpeg, [
    "-loglevel", "error", "-f", "lavfi", "-i", "testsrc2=size=640x360:rate=30", "-f", "lavfi", "-i", "sine=f=440",
    "-t", "2", "-c:v", "libx265", "-preset", "ultrafast", "-pix_fmt", "yuv420p10le",
    "-x265-params", "log-level=none:colorprim=bt2020:transfer=arib-std-b67:colormatrix=bt2020nc",
    "-tag:v", "hvc1", "-c:a", "pcm_s16le", "-shortest", out,
  ]);
  hevcClip = readFileSync(out);
});
afterAll(() => {
  if (clipDir) rmSync(clipDir, { recursive: true, force: true });
});

describe.skipIf(!ffmpeg)("making a copy every browser plays", () => {
  useTempDataDir();

  async function shootWithVideo(bytes: Buffer, name = "IMG_0001.MOV") {
    const project = await createProject("Videos");
    const added = await addPhoto(project.id, { bytes: PHOTO_BYTES, mimeType: "image/jpeg", originalName: `${name}.jpg` });
    const photoId = added.photos[0].id;
    const started = await startRoute(json("POST", { name, type: "video/quicktime", size: bytes.length }), ctx(project.id, photoId));
    const { target, mimeType } = (await started.json()) as { target: { url: string; headers: Record<string, string> }; mimeType: string };
    await localUpload(new Request(new URL(target.url, BASE), { method: "PUT", headers: { ...headers, ...target.headers }, body: new Uint8Array(bytes) }));
    expect((await finishRoute(json("PATCH", { name, type: mimeType }), ctx(project.id, photoId))).status).toBe(200);
    return { id: project.id, photoId };
  }

  it("turns iPhone HDR HEVC into H.264 MP4, keeps the original, and plays it with ranges", async () => {
    const { id, photoId } = await shootWithVideo(hevcClip!);
    const made = await makeRoute(json("POST", {}), ctx(id, photoId));
    expect(made.status).toBe(200);
    const photo = (await getProject(id)).photos[0];
    expect(photo.playable && "bytes" in photo.playable && photo.playable.bytes > 0).toBe(true);
    expect(photo.original?.bytes).toBe(hevcClip!.length);

    const folder = path.join(dataDir(), "uploads", id);
    const files = await readdir(folder);
    expect(files.some((f) => f.endsWith("-original.mov"))).toBe(true);
    const copy = files.find((f) => f.endsWith("-playable.mp4"))!;
    const facts = await probeVideo(path.join(folder, copy));
    expect(facts).toMatchObject({ videoCodec: "h264", pixelFormat: "yuv420p", audioCodec: "aac", hdr: false });

    const play = await playRoute(new Request(`${BASE}/x`, { headers: { ...headers, range: "bytes=0-99" } }), ctx(id, photoId));
    expect(play.status).toBe(206);
    expect(play.headers.get("content-type")).toBe("video/mp4");

    // Asking again doesn't convert again.
    const again = await makeRoute(json("POST", {}), ctx(id, photoId));
    expect(((await again.json()) as { project: { photos: { playable: unknown }[] } }).project.photos[0].playable).toEqual(photo.playable);

    // It goes with its video.
    await removePhoto(id, photoId);
    expect((await readdir(folder)).some((f) => f.includes("-playable."))).toBe(false);
  }, 60_000);

  it("never lets a playlist dressed up as a video open other files or web addresses", async () => {
    let asked = 0;
    const server = createServer((_req, res) => {
      asked++;
      res.end();
    });
    await new Promise<void>((ready) => server.listen(0, "127.0.0.1", ready));
    const { port } = server.address() as AddressInfo;
    try {
      const playlist = (target: string) => Buffer.from(`#EXTM3U\n#EXT-X-TARGETDURATION:10\n#EXTINF:1,\n${target}\n#EXT-X-ENDLIST\n`);
      writeFileSync(path.join(clipDir, "input.m3u8"), playlist(`http://127.0.0.1:${port}/secret.ts`));
      writeFileSync(path.join(clipDir, "list.mov"), "ffconcat version 1.0\nfile IMG_0001.MOV\n");
      for (const name of ["input.m3u8", "list.mov"]) {
        expect((await probeVideo(path.join(clipDir, name))).videoCodec, name).toBeUndefined();
      }
      expect(asked).toBe(0);

      // The same through the app's own upload, named by the person.
      const { id, photoId } = await shootWithVideo(playlist(`http://127.0.0.1:${port}/secret.ts`), "wedding.m3u8");
      await makeRoute(json("POST", {}), ctx(id, photoId));
      expect((await getProject(id)).photos[0].playable).toMatchObject({ failed: "unreadable" });
      expect(asked).toBe(0);
    } finally {
      server.close();
    }
  }, 60_000);

  it("still opens every kind of video file the app takes", async () => {
    const kinds: [string, string[]][] = [
      ["mov", []], ["mp4", []], ["m4v", ["-f", "mp4"]], ["webm", ["-c:v", "libvpx"]], ["mkv", []], ["avi", ["-c:v", "mpeg4"]], ["mts", ["-f", "mpegts"]],
      ["mxf", ["-c:v", "mpeg2video"]], ["3gp", ["-c:v", "mpeg4"]], ["3g2", ["-c:v", "mpeg4"]], ["wmv", ["-c:v", "wmv2"]], ["flv", ["-c:v", "flv"]],
      ["mpeg", ["-c:v", "mpeg2video"]], ["ogv", ["-c:v", "libtheora"]], ["dv", ["-s", "720x480", "-r", "30000/1001", "-pix_fmt", "yuv411p", "-c:v", "dvvideo"]],
    ];
    // Every video extension uploads.ts stores is made and opened here.
    const stored = new Set(Object.entries(ORIGINAL_TYPES).filter(([type]) => isVideoMime(type)).map(([, ext]) => ext));
    expect(new Set(kinds.map(([ext]) => ext))).toEqual(stored);
    for (const [ext, args] of kinds) {
      const file = path.join(clipDir, `kind.${ext}`);
      execFileSync(ffmpeg!, ["-y", "-loglevel", "error", "-f", "lavfi", "-i", "testsrc2=size=352x288:rate=25", "-t", "0.4", "-pix_fmt", "yuv420p", ...args, file]);
      expect((await probeVideo(file)).videoCodec, ext).toBeDefined();
    }
  }, 60_000);

  it("never runs the rare decoders most ffmpeg holes are in", async () => {
    // GoPro CineForm in an .avi, the shape of CVE-2026-70632.
    const file = path.join(clipDir, "rare.avi");
    execFileSync(ffmpeg!, ["-y", "-loglevel", "error", "-f", "lavfi", "-i", "testsrc2=size=352x288:rate=25", "-t", "0.2", "-pix_fmt", "yuv422p10le", "-c:v", "cfhd", file]);
    await expect(runFfmpeg(["-i", file, "-f", "null", "-"], 30_000)).rejects.toThrow();
  }, 60_000);

  it("switches off the parts of ffmpeg with known holes, for any input", () => {
    // The way in for CVE-2026-145314 (a made-up MPEG-2 video).
    const args = guardedArgs(["-y", "-i", "a.mpg", "-i", "b.mov", "-f", "null", "-"]);
    const inputs = args.flatMap((arg, i) => (arg === "-i" ? [i] : []));
    expect(inputs).toHaveLength(2);
    for (const [n, at] of inputs.entries()) {
      const before = args.slice(n ? inputs[n - 1] : 0, at);
      expect(before[before.indexOf("-thread_type") + 1]).toBe("frame");
      expect(before).not.toContain("slice");
    }
    // And CVE-2025-1594, whenever this app makes AAC sound itself.
    const made = playableArgs("a.mpg", "out.mp4", { videoCodec: "mpeg2video", audioCodec: "ac3", hdr: false });
    expect(made[made.indexOf("-aac_tns") + 1]).toBe("0");
  });

  it("refuses a small file with an enormous picture in it", async () => {
    const file = path.join(clipDir, "huge.mov");
    execFileSync(ffmpeg!, ["-y", "-loglevel", "error", "-f", "lavfi", "-i", "color=black:size=8000x8000:rate=1", "-frames:v", "1", "-c:v", "png", file]);
    await expect(runFfmpeg(["-i", file, "-frames:v", "1", "-f", "null", "-"], 30_000)).rejects.toThrow();
  }, 60_000);

  it("runs without any of the server's keys", async () => {
    vi.stubEnv("SUPABASE_SECRET_KEY", "sb_secret_test");
    const spawned = vi.mocked(spawn);
    spawned.mockClear();
    await probeVideo(path.join(clipDir, "IMG_0001.MOV"));
    expect(Object.keys(spawned.mock.calls[0][2].env ?? {}).sort()).toEqual(["GCONV_PATH", "NODE_ENV", "PATH"]);
    vi.unstubAllEnvs();
  });

  it("remembers a file it can't read, and tries again only when asked", async () => {
    const { id, photoId } = await shootWithVideo(Buffer.from("not really a video at all"), "broken.mov");
    await makeRoute(json("POST", {}), ctx(id, photoId));
    expect((await getProject(id)).photos[0].playable).toMatchObject({ failed: "unreadable" });
    const retried = await makeRoute(json("POST", { retry: true }), ctx(id, photoId));
    expect(retried.status).toBe(200);
    const missing = await playRoute(new Request(`${BASE}/x`, { headers }), ctx(id, photoId));
    expect(missing.status).toBe(404);
  }, 60_000);

  it("tries again by itself when an older converter recorded the failure", async () => {
    const { id, photoId } = await shootWithVideo(hevcClip!);
    // What the first converter saved for every video on Vercel.
    await updateProject(id, (project) => {
      project.photos[0].playable = { failed: "unreadable", madeAt: "2026-12-07T00:00:00.000Z" };
    });
    expect((await makeRoute(json("POST", {}), ctx(id, photoId))).status).toBe(200);
    const playable = (await getProject(id)).photos[0].playable;
    expect(playable && "bytes" in playable && playable.bytes > 0).toBe(true);
  }, 60_000);
});

describe.skipIf(!ffmpeg)("handing ffmpeg the original", () => {
  // ffmpeg-static can't look up host names, so a signed storage link is
  // downloaded to disk first instead of being passed to ffmpeg.
  it("downloads a linked original to a local file ffmpeg can read", async () => {
    const server = createServer((_request, response) => {
      response.writeHead(200, { "content-type": "video/quicktime" });
      response.end(hevcClip);
    });
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    const dir = mkdtempSync(path.join(os.tmpdir(), "cc-disk-"));
    try {
      const link = `http://127.0.0.1:${(server.address() as AddressInfo).port}/signed?token=x`;
      const file = await originalOnDisk({ link }, "IMG_0001.MOV", dir);
      expect(file.startsWith(dir)).toBe(true);
      expect(path.extname(file)).toBe(".MOV");
      expect(readFileSync(file).equals(hevcClip!)).toBe(true);
      expect((await probeVideo(file)).videoCodec).toBe("hevc");
    } finally {
      server.close();
      rmSync(dir, { recursive: true, force: true });
    }
  }, 30_000);

  it("says so when the original can't be downloaded", async () => {
    const server = createServer((_request, response) => {
      response.writeHead(404);
      response.end();
    });
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    const dir = mkdtempSync(path.join(os.tmpdir(), "cc-disk-"));
    try {
      const link = `http://127.0.0.1:${(server.address() as AddressInfo).port}/gone`;
      await expect(originalOnDisk({ link }, "a.mov", dir)).rejects.toThrow("404");
    } finally {
      server.close();
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
