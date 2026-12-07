import { execFile } from "node:child_process";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { promisify } from "node:util";
import { getProject, readOriginal, updateProject, updateVideoMedia } from "./store";
import { transcribeAudio } from "./voice";
import type { Project } from "./types";

const run = promisify(execFile);

/**
 * Extracts a crisp poster frame, duration, and spoken-audio transcript from an
 * uploaded video original using ffmpeg/ffprobe when available on the host.
 * Fails gracefully if ffmpeg isn't installed or the clip has no audio track.
 */
export async function processUploadedVideo(projectId: string, photoId: string): Promise<Project> {
  const original = await readOriginal(projectId, photoId);
  const tmpDir = await mkdtemp(path.join(os.tmpdir(), "cc-video-"));
  try {
    let sourceInput: string;
    if ("bytes" in original) {
      const ext = path.extname(original.name) || ".mp4";
      sourceInput = path.join(tmpDir, `input${ext}`);
      await writeFile(sourceInput, original.bytes);
    } else {
      sourceInput = original.link;
    }

    let durationSeconds: number | undefined;
    try {
      const { stdout } = await run(
        "ffprobe",
        ["-v", "error", "-show_entries", "format=duration", "-of", "default=noprint_wrappers=1:nokey=1", sourceInput],
        { timeout: 15_000 },
      );
      const parsed = Number.parseFloat(stdout.trim());
      if (Number.isFinite(parsed) && parsed > 0) durationSeconds = Math.round(parsed);
    } catch {
      // ffprobe unavailable or stream duration unreadable.
    }

    const posterPath = path.join(tmpDir, "poster.jpg");
    const thumbPath = path.join(tmpDir, "thumb.jpg");
    const seekSec = durationSeconds && durationSeconds > 2 ? "1" : "0";
    let poster: Buffer | undefined;
    let thumb: Buffer | undefined;
    try {
      await run(
        "ffmpeg",
        ["-y", "-ss", seekSec, "-i", sourceInput, "-vframes", "1", "-vf", "scale='min(1568,iw)':-2", "-q:v", "3", posterPath],
        { timeout: 25_000 },
      );
      poster = await readFile(posterPath);
      await run(
        "ffmpeg",
        ["-y", "-i", posterPath, "-vf", "scale='min(640,iw)':-2", "-q:v", "4", thumbPath],
        { timeout: 10_000 },
      );
      thumb = await readFile(thumbPath);
    } catch {
      // ffmpeg unavailable or codec unsupported for frame extraction; keep browser poster.
    }

    let transcript: string | undefined;
    const audioPath = path.join(tmpDir, "audio.mp3");
    try {
      await run(
        "ffmpeg",
        ["-y", "-i", sourceInput, "-vn", "-t", "240", "-ac", "1", "-ar", "16000", "-b:a", "48k", "-f", "mp3", audioPath],
        { timeout: 45_000 },
      );
      const audioBytes = await readFile(audioPath);
      if (audioBytes.length > 512) {
        const res = await transcribeAudio(projectId, { bytes: audioBytes, mimeType: "audio/mpeg" });
        if (res.text.trim()) transcript = res.text.trim();
      }
    } catch {
      // Silent video, no audio stream, or transcription not configured.
    }

    let project = await updateVideoMedia(projectId, photoId, {
      poster,
      thumb,
      durationSeconds,
      transcript,
    });

    // If audio yielded a transcript and it isn't already summarized in notes, leave it attached on the photo
    // (prompts.ts feeds videoTranscript to Narrative, Social, Blog, and TikTok generation) and auto-populate
    // an empty description so the photographer sees it in the UI right away.
    if (transcript) {
      project = await updateProject(projectId, (p) => {
        const target = p.photos.find((item) => item.id === photoId);
        if (target && !target.description.trim()) {
          target.description = transcript.slice(0, 480);
        }
      });
    }
    return project;
  } catch {
    return getProject(projectId);
  } finally {
    await rm(tmpDir, { recursive: true, force: true }).catch(() => undefined);
  }
}
