import { mkdtemp, readFile, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { AppError, badRequest, notFound } from "./errors";
import { FfmpegError, ffmpegBinary, originalOnDisk, probeVideo, runFfmpeg, type VideoFacts } from "./ffmpeg";
import { getProject, readOriginal, savePlayable } from "./store";
import { playableFailure, type Project } from "./types";

/**
 * A copy of an uploaded video that plays in every browser.
 *
 * Phones and cameras record in formats only some browsers can show: iPhone
 * HEVC (often 10-bit HDR) plays in Safari but not in Firefox or in Chrome
 * on many computers; ProRes, MKV, AVI, WMV, MTS and MXF play almost
 * nowhere. So once a video is in, the server makes an H.264 + AAC MP4 of
 * it, at most 1080p, with HDR toned down to normal range so the colors
 * look right. The original is never changed: posting and downloading use it.
 *
 * When the video is already H.264 in 8-bit color, the picture is copied
 * as it is into an MP4 (a few seconds, no quality change) instead.
 */

/** Hobby functions stop at 300 s; leave room to store the copy after. */
const CONVERT_LIMIT_MS = 250_000;

/** Video the browser plays as it is: H.264 in 8-bit 4:2:0. */
export function canCopyPicture(facts: VideoFacts): boolean {
  return facts.videoCodec === "h264" && (facts.pixelFormat === "yuv420p" || facts.pixelFormat === "yuvj420p") && !facts.hdr;
}

/** Sound every browser plays inside MP4. */
function canCopySound(facts: VideoFacts): boolean {
  return facts.audioCodec === "aac" || facts.audioCodec === "mp3";
}

/** At most 1080 on the short side (so 4K becomes 1080p), never larger than it was, always even. */
const SCALE_W = "'if(gt(iw,ih),-2,min(1080,iw))'";
const SCALE_H = "'if(gt(iw,ih),min(1080,ih),-2)'";

/** The ffmpeg arguments that turn `input` into a playable MP4 at `output`. Exported for tests. */
export function playableArgs(input: string, output: string, facts: VideoFacts): string[] {
  const args = ["-y", "-i", input, "-map", "0:v:0", "-map", "0:a:0?", "-sn", "-dn", "-map_metadata", "-1"];
  if (canCopyPicture(facts)) {
    args.push("-c:v", "copy");
  } else {
    const filter = facts.hdr
      ? // HDR to normal range: scale first (cheaper), then tone map.
        `zscale=w=${SCALE_W}:h=${SCALE_H}:t=linear:npl=100,format=gbrpf32le,zscale=p=bt709,tonemap=tonemap=hable:desat=0,zscale=t=bt709:m=bt709:r=tv,format=yuv420p`
      : `scale=w=${SCALE_W}:h=${SCALE_H},format=yuv420p`;
    args.push(
      "-vf",
      filter,
      "-c:v",
      "libx264",
      "-preset",
      "veryfast",
      "-crf",
      "22",
      "-profile:v",
      "high",
      "-maxrate",
      "10M",
      "-bufsize",
      "20M",
    );
  }
  if (!facts.audioCodec) args.push("-an");
  else if (canCopySound(facts)) args.push("-c:a", "copy");
  // aac_tns off: that step of the encoder has a memory hole in ffmpeg 7.0.2 (CVE-2025-1594).
  else args.push("-c:a", "aac", "-aac_tns", "0", "-b:a", "160k", "-ac", "2");
  // Playback starts before the whole file has arrived.
  args.push("-movflags", "+faststart", "-f", "mp4", output);
  return args;
}

/** True when the video can be converted on this server at all. */
export function canMakePlayable(): boolean {
  return !!ffmpegBinary();
}

/**
 * Makes (or returns the already made) playable copy of a video. A copy that
 * failed before is only tried again with `retry` (or when an older
 * converter recorded the failure). Throws when the server
 * can't convert videos at all (no ffmpeg).
 */
export async function makePlayable(projectId: string, photoId: string, options: { retry?: boolean } = {}): Promise<Project> {
  const project = await getProject(projectId);
  const photo = project.photos.find((p) => p.id === photoId);
  if (!photo) throw notFound("Video");
  if (!photo.original || photo.mediaKind !== "video") throw badRequest("That isn't an uploaded video.");
  if (photo.playable && "bytes" in photo.playable) return project;
  if (playableFailure(photo.playable) && !options.retry) return project;
  if (!canMakePlayable()) {
    throw new AppError(503, "NO_CONVERTER", "This server can't convert videos right now.");
  }
  const madeFrom = { mimeType: photo.original.mimeType, bytes: photo.original.bytes };

  const original = await readOriginal(projectId, photoId);
  const dir = await mkdtemp(path.join(os.tmpdir(), "cc-playable-"));
  try {
    const input = await originalOnDisk(original, photo.original.name, dir);
    const facts = await probeVideo(input);
    if (!facts.videoCodec) return savePlayable(projectId, photoId, madeFrom, { failed: "unreadable" });
    const output = path.join(dir, "playable.mp4");
    try {
      await runFfmpeg(playableArgs(input, output, facts), CONVERT_LIMIT_MS);
    } catch (error) {
      if (error instanceof FfmpegError && error.timedOut) {
        return savePlayable(projectId, photoId, madeFrom, { failed: "too-long" });
      }
      // A copied picture can still fail to fit MP4 (rare odd streams): convert it fully instead.
      if (!canCopyPicture(facts)) return savePlayable(projectId, photoId, madeFrom, { failed: "unreadable" });
      await runFfmpeg(playableArgs(input, output, { ...facts, videoCodec: "unknown" }), CONVERT_LIMIT_MS).catch(() => {
        throw new FfmpegError("unreadable");
      });
    }
    return await savePlayable(projectId, photoId, madeFrom, { bytes: await readFile(output) });
  } catch (error) {
    if (error instanceof FfmpegError) {
      return savePlayable(projectId, photoId, madeFrom, { failed: error.timedOut ? "too-long" : "unreadable" });
    }
    throw error;
  } finally {
    await rm(dir, { recursive: true, force: true }).catch(() => undefined);
  }
}
