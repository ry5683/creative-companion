import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { mkdtemp, rm, stat, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { AppError } from "../errors";
import type { TranscriptToken } from "../types";
import type { TranscriptionInput, TranscriptionProvider, TranscriptionResult } from "./provider";

/**
 * Whisper large-v3-turbo through whisper.cpp, run on this Mac. The audio
 * never leaves the machine: it is written to a private temporary folder,
 * converted with ffmpeg, transcribed, and the folder is deleted straight
 * after, whether the transcription worked or not.
 *
 * This only works while the app itself runs on the Mac that has whisper.cpp
 * installed (`npm run setup:transcription`).
 */

const SEARCH = ["/opt/homebrew/bin", "/usr/local/bin", "/usr/bin"];

function findBinary(names: string[], override?: string): string | null {
  if (override) return existsSync(/* turbopackIgnore: true */ override) ? override : null;
  const dirs = [...(process.env.PATH ?? "").split(path.delimiter), ...SEARCH].filter(Boolean);
  for (const dir of dirs) {
    for (const name of names) {
      const candidate = path.join(dir, name);
      if (existsSync(/* turbopackIgnore: true */ candidate)) return candidate;
    }
  }
  return null;
}

export function whisperPaths() {
  return {
    whisper: findBinary(["whisper-cli", "whisper-cpp"], process.env.WHISPER_CLI),
    ffmpeg: findBinary(["ffmpeg"], process.env.FFMPEG),
    model: process.env.WHISPER_MODEL || path.join(os.homedir(), ".cache", "creative-companion", "ggml-large-v3-turbo.bin"),
  };
}

/** What is missing for on-device transcription, or null when it can run. */
export function whisperMissing(): string | null {
  const paths = whisperPaths();
  if (!paths.whisper) return "whisper.cpp is not installed";
  if (!paths.ffmpeg) return "ffmpeg is not installed";
  if (!existsSync(/* turbopackIgnore: true */ paths.model)) return "the Whisper model has not been downloaded";
  return null;
}

function run(command: string, args: string[], timeoutMs: number): Promise<string> {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, { stdio: ["ignore", "pipe", "pipe"] });
    let out = "";
    let err = "";
    const timer = setTimeout(() => child.kill("SIGKILL"), timeoutMs);
    child.stdout.on("data", (chunk) => (out += chunk));
    child.stderr.on("data", (chunk) => (err += chunk));
    child.on("error", (error) => {
      clearTimeout(timer);
      reject(error);
    });
    child.on("close", (code, signal) => {
      clearTimeout(timer);
      if (code === 0) resolve(out);
      else reject(new Error(signal ? `stopped (${signal})` : (err || out || `exit ${code}`).trim().slice(-500)));
    });
  });
}

const EXTENSIONS: Record<string, string> = {
  "audio/webm": "webm",
  "audio/mp4": "m4a",
  "audio/ogg": "ogg",
  "audio/mpeg": "mp3",
  "audio/wav": "wav",
};

/** Whisper reads the prompt as text said just before, so naming the people nudges spelling. */
export function whisperPrompt(keyterms: string[]): string {
  return keyterms.length ? `Notes about a shoot with ${keyterms.slice(0, 40).join(", ")}.` : "";
}

export class WhisperProvider implements TranscriptionProvider {
  readonly name = "whisper";
  readonly model = "whisper-large-v3-turbo";

  async transcribe(input: TranscriptionInput): Promise<TranscriptionResult> {
    const missing = whisperMissing();
    if (missing) {
      throw new AppError(
        500,
        "TRANSCRIPTION_NOT_CONFIGURED",
        `On-device transcription is not set up: ${missing}. Run npm run setup:transcription, or switch to cloud transcription.`,
      );
    }
    const paths = whisperPaths();
    const folder = await mkdtemp(path.join(os.tmpdir(), "cc-voice-"));
    try {
      const source = path.join(folder, `note.${EXTENSIONS[input.mimeType] ?? "webm"}`);
      const wav = path.join(folder, "note.wav");
      await writeFile(source, input.bytes, { mode: 0o600 });
      try {
        await run(paths.ffmpeg!, ["-nostdin", "-loglevel", "error", "-i", source, "-ar", "16000", "-ac", "1", "-c:a", "pcm_s16le", wav], 60_000);
      } catch {
        throw new AppError(502, "TRANSCRIPTION_FAILED", "The recording could not be read on this Mac. Try recording again.");
      }
      const args = ["-m", paths.model, "-f", wav, "-l", "en", "-nt", "-np"];
      const prompt = whisperPrompt(input.keyterms);
      if (prompt) args.push("--prompt", prompt);
      let output: string;
      try {
        output = await run(paths.whisper!, args, 300_000);
      } catch {
        throw new AppError(502, "TRANSCRIPTION_FAILED", "Whisper could not transcribe this recording on this Mac. Try again.");
      }
      // Whisper marks non-speech as [BLANK_AUDIO], (laughs) and similar.
      const text = output
        .replace(/\[[^\]]*\]/g, " ")
        .replace(/\s+/g, " ")
        .trim();
      const { size } = await stat(wav);
      const tokens: TranscriptToken[] = text
        .split(" ")
        .filter(Boolean)
        .map((word) => ({ text: word, start: null, end: null, type: "word" }));
      return {
        text,
        tokens,
        language: "en",
        // 16 kHz, 16-bit, mono, after a 44-byte header.
        durationSeconds: Math.max(0, Math.round(((size - 44) / 32_000) * 10) / 10),
        // Nothing was sent anywhere, so there is nothing to delete.
        remoteTranscriptDeleted: null,
      };
    } finally {
      await rm(folder, { recursive: true, force: true });
    }
  }
}
