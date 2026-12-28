import { spawn } from "node:child_process";
import { accessSync, chmodSync, constants, copyFileSync, createWriteStream, existsSync } from "node:fs";
import { writeFile } from "node:fs/promises";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import type { ReadableStream as WebReadableStream } from "node:stream/web";
import os from "node:os";
import path from "node:path";

/**
 * Finding and running ffmpeg on the server.
 *
 * Hosted (Vercel) has no ffmpeg installed, so the app ships its own: the
 * `ffmpeg-static` package downloads a Linux build at install time, and
 * next.config.ts copies it into the video routes (outputFileTracingIncludes).
 * Locally the same binary is used, or an installed ffmpeg, or FFMPEG.
 */

let found: string | null | undefined;

/** The ffmpeg to run, or null when there is none. */
export function ffmpegBinary(): string | null {
  if (found !== undefined) return found;
  const candidates = [
    process.env.FFMPEG,
    path.join(/* turbopackIgnore: true */ process.cwd(), "node_modules", "ffmpeg-static", process.platform === "win32" ? "ffmpeg.exe" : "ffmpeg"),
    ...(process.env.PATH ?? "").split(path.delimiter).map((dir) => dir && path.join(dir, "ffmpeg")),
    "/opt/homebrew/bin/ffmpeg",
    "/usr/local/bin/ffmpeg",
    "/usr/bin/ffmpeg",
  ];
  const binary = candidates.find((c): c is string => !!c && existsSync(/* turbopackIgnore: true */ c)) ?? null;
  found = binary && runnable(binary);
  return found;
}

/**
 * The binary itself when it may be run; otherwise (a bundle that lost its
 * "executable" flag) a runnable copy in the temp folder, or null.
 */
function runnable(binary: string): string | null {
  try {
    accessSync(/* turbopackIgnore: true */ binary, constants.X_OK);
    return binary;
  } catch {
    try {
      const copy = path.join(os.tmpdir(), "cc-ffmpeg");
      if (!existsSync(/* turbopackIgnore: true */ copy)) copyFileSync(/* turbopackIgnore: true */ binary, copy);
      chmodSync(copy, 0o755);
      return copy;
    } catch {
      return null;
    }
  }
}

export class FfmpegError extends Error {
  constructor(
    message: string,
    readonly timedOut = false,
  ) {
    super(message);
  }
}

/**
 * What ffmpeg may open. It decides what a file is from its contents and
 * name, so an "upload" can really be a playlist that tells ffmpeg to open
 * other files or web addresses. Only real video containers (the types in
 * lib/uploads.ts, ORIGINAL_TYPES) and the poster JPEG this app makes itself
 * are allowed, and only from disk. A new upload type needs its container
 * added here too; tests/playable-video.test.ts checks each one.
 */
const SAFE_INPUT = [
  "-protocol_whitelist",
  "file",
  "-format_whitelist",
  "mov,mp4,m4a,3gp,3g2,mj2,matroska,webm,avi,mpegts,mxf,asf,flv,mpeg,mpegvideo,ogg,dv,hevc,h264,jpeg_pipe,image2",
  // Only the decoders real cameras, phones and editors need, out of about 500. Most of ffmpeg's
  // security holes are in rare ones: CVE-2026-70632 let a made-up CineForm .avi run code, and the
  // version ffmpeg-static ships (7.0.2) has no fix. Remove nothing here without checking uploads.
  "-codec_whitelist",
  [
    "h264,hevc,av1,libdav1d,libaom-av1,vp8,vp9,libvpx,libvpx-vp9,mpeg4,mpeg2video,mpeg1video,h263,prores,dnxhd,mjpeg,png,dvvideo",
    "wmv1,wmv2,wmv3,vc1,flv,theora,v210,qtrle,msmpeg4,msmpeg4v2,rawvideo",
    "aac,aac_fixed,aac_latm,mp3,mp3float,mp2,mp2float,ac3,ac3_fixed,eac3,dca,opus,libopus,vorbis,flac,alac,wmav1,wmav2,wmapro,amrnb,amrwb",
    "pcm_s8,pcm_f64le,pcm_f64be,pcm_dvd,pcm_s16le,pcm_s16be,pcm_s24le,pcm_s24be,pcm_s32le,pcm_s32be,pcm_f32le,pcm_f32be,pcm_u8,pcm_alaw,pcm_mulaw,pcm_bluray,pcm_s16le_planar,adpcm_ms,adpcm_ima_wav,adpcm_ima_qt",
  ].join(","),
  // Decode one picture per worker, never one picture split between workers. A made-up MPEG-2 video
  // could write outside its memory that way (CVE-2026-145314, also not fixed in 7.0.2).
  "-thread_type",
  "frame",
  // A tiny file can claim an enormous picture and use up the server's memory. 8K video is 35 million.
  "-max_pixels",
  "40000000",
];

/** ffmpeg's arguments with SAFE_INPUT put before every input, so no caller can forget it. */
export function guardedArgs(args: string[]): string[] {
  return args.flatMap((arg) => (arg === "-i" ? [...SAFE_INPUT, arg] : [arg]));
}

/**
 * Runs ffmpeg and resolves with what it printed to stderr (where it writes
 * everything, including the file's description). Rejects when it fails or
 * takes longer than `timeoutMs`, unless `allowFailure` (used for probing,
 * where ffmpeg always exits with an error because no output is given).
 */
export function runFfmpeg(args: string[], timeoutMs: number, allowFailure = false): Promise<string> {
  const binary = ffmpegBinary();
  if (!binary) return Promise.reject(new FfmpegError("ffmpeg is not available"));
  return new Promise((resolve, reject) => {
    const child = spawn(/* turbopackIgnore: true */ binary, ["-hide_banner", "-nostdin", ...guardedArgs(args)], {
      stdio: ["ignore", "ignore", "pipe"],
      // ffmpeg opens strangers' files, so it isn't handed the server's keys.
      // GCONV_PATH points nowhere on purpose: the static build crashes when it loads the system's
      // character tables, which it did for every camera .mts file.
      env: { NODE_ENV: process.env.NODE_ENV, PATH: process.env.PATH, GCONV_PATH: "/nonexistent" },
    });
    let err = "";
    let timedOut = false;
    const timer = setTimeout(() => {
      timedOut = true;
      child.kill("SIGKILL");
    }, timeoutMs);
    child.stderr.on("data", (chunk: Buffer) => {
      // Keep the end: that's where the reason for a failure is.
      err = (err + chunk.toString()).slice(-20_000);
    });
    child.on("error", (error) => {
      clearTimeout(timer);
      reject(new FfmpegError(error.message));
    });
    child.on("close", (code) => {
      clearTimeout(timer);
      if (timedOut) return reject(new FfmpegError("ffmpeg took too long", true));
      if (code === 0 || allowFailure) return resolve(err);
      reject(new FfmpegError(err.trim().split("\n").slice(-3).join(" ") || `ffmpeg exited with ${code}`));
    });
  });
}

/** What ffmpeg says is inside a video file. */
export interface VideoFacts {
  durationSeconds?: number;
  /** "h264", "hevc", "prores", ... */
  videoCodec?: string;
  /** "yuv420p", "yuv420p10le", ... */
  pixelFormat?: string;
  width?: number;
  height?: number;
  /** "aac", "pcm_s16le", ... Undefined when there is no sound. */
  audioCodec?: string;
  /** HDR (HLG or PQ, as iPhones and newer Android phones record) needs tone mapping to look right as SDR. */
  hdr: boolean;
}

/** Reads ffmpeg's description of a file (`ffmpeg -i file`). Exported for tests. */
export function parseVideoFacts(text: string): VideoFacts {
  const facts: VideoFacts = { hdr: false };
  const duration = /Duration:\s*(\d+):(\d+):(\d+(?:\.\d+)?)/.exec(text);
  if (duration) {
    const seconds = Number(duration[1]) * 3600 + Number(duration[2]) * 60 + Number(duration[3]);
    if (seconds > 0) facts.durationSeconds = seconds;
  }
  // The first video stream that isn't an attached cover picture.
  const videoLine = text
    .split("\n")
    .find((line) => /Stream #\d+:\d+.*: Video: /.test(line) && !/attached pic/.test(line));
  if (videoLine) {
    const after = videoLine.slice(videoLine.indexOf("Video: ") + 7);
    facts.videoCodec = /^([a-z0-9_]+)/i.exec(after)?.[1]?.toLowerCase();
    // The pixel format is the first word after the codec part that looks like one.
    facts.pixelFormat = /,\s*((?:yuv|yuvj|nv|p0|gray|rgb|bgr|gbr)[a-z0-9]*)/i.exec(after)?.[1]?.toLowerCase();
    const size = /,\s*(\d{2,5})x(\d{2,5})/.exec(after);
    if (size) {
      facts.width = Number(size[1]);
      facts.height = Number(size[2]);
    }
    facts.hdr = /arib-std-b67|smpte2084/.test(after);
  }
  const audioLine = text.split("\n").find((line) => /Stream #\d+:\d+.*: Audio: /.test(line));
  if (audioLine) facts.audioCodec = /Audio: ([a-z0-9_]+)/i.exec(audioLine)?.[1]?.toLowerCase();
  return facts;
}

/** Describes a video file or link. */
export async function probeVideo(input: string): Promise<VideoFacts> {
  return parseVideoFacts(await runFfmpeg(["-i", input], 30_000, true));
}

/**
 * Puts an original where ffmpeg can read it: a file in `dir`.
 *
 * Never hand ffmpeg a link. The bundled build is statically linked, and
 * a static glibc can't look up host names: on Vercel it crashed on the
 * storage link, so no video was ever converted. Node downloads it instead,
 * straight to disk (Vercel's temp folder holds 500 MB).
 */
export async function originalOnDisk(
  original: { link: string } | { bytes: Buffer },
  name: string,
  dir: string,
): Promise<string> {
  const extension = path.extname(name).replace(/[^.a-z0-9]/gi, "").slice(0, 8) || ".mov";
  const file = path.join(dir, `input${extension}`);
  if ("bytes" in original) {
    await writeFile(file, original.bytes);
    return file;
  }
  const response = await fetch(original.link);
  if (!response.ok || !response.body) throw new Error(`The original couldn't be downloaded (${response.status}).`);
  await pipeline(Readable.fromWeb(response.body as WebReadableStream<Uint8Array>), createWriteStream(file));
  return file;
}
