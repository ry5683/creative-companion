import { spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import { mkdir, readFile, readdir, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { CLIPS, VOCABULARY, type Clip } from "./clips";

/**
 * Runs each recorded clip through every installed engine and scores how
 * many names came back spelled right. Names right is the score that
 * decides it; overall word error rate matters much less.
 */

/* ------------------------------------------------------------ scoring */

/** Lowercase, accents removed, letters and digits only: "Pic-Time" and "pic time" match. */
export function squash(text: string): string {
  return text
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/[^a-z0-9]/g, "");
}

/** Words for error-rate counting: lowercase, accents and punctuation removed. */
export function words(text: string): string[] {
  return text
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/[^a-z0-9'\s-]/g, " ")
    .replace(/-/g, " ")
    .split(/\s+/)
    .filter(Boolean);
}

/** Word error rate: edits needed to turn the transcript into the script, over the script's length. */
export function wordErrorRate(reference: string, hypothesis: string): number {
  const ref = words(reference);
  const hyp = words(hypothesis);
  if (ref.length === 0) return hyp.length === 0 ? 0 : 1;
  let previous = Array.from({ length: hyp.length + 1 }, (_, j) => j);
  for (let i = 1; i <= ref.length; i++) {
    const current = [i];
    for (let j = 1; j <= hyp.length; j++) {
      const cost = ref[i - 1] === hyp[j - 1] ? 0 : 1;
      current[j] = Math.min(previous[j] + 1, current[j - 1] + 1, previous[j - 1] + cost);
    }
    previous = current;
  }
  return previous[hyp.length] / ref.length;
}

/**
 * Which of the clip's terms appear in the transcript. Accents, case,
 * spaces and hyphens are ignored, so "Joaquin" counts for "Joaquín"; a
 * different spelling ("Juhee") does not.
 */
export function scoreTerms(terms: string[], transcript: string): { right: string[]; wrong: string[] } {
  const haystack = squash(transcript);
  const right: string[] = [];
  const wrong: string[] = [];
  for (const term of terms) (haystack.includes(squash(term)) ? right : wrong).push(term);
  return { right, wrong };
}

/* ------------------------------------------------------------ engines */

const TOOLS = path.join(os.homedir(), ".cache", "creative-companion");

export interface Engine {
  name: string;
  /** Whether audio leaves this Mac. */
  local: boolean;
  /** Why it is unavailable, or null when it can run. */
  unavailable: () => string | null;
  transcribe: (wavPath: string, originalPath: string, vocabulary: string[]) => Promise<string>;
}

function which(command: string): string | null {
  const result = spawnSync("/bin/sh", ["-c", `command -v ${command}`], { encoding: "utf8" });
  const found = result.stdout.trim();
  if (found) return found;
  const local = path.join(os.homedir(), ".local", "bin", command);
  return existsSync(local) ? local : null;
}

function run(command: string, args: string[]): string {
  const result = spawnSync(command, args, { encoding: "utf8", maxBuffer: 20 * 1024 * 1024, timeout: 600_000 });
  if (result.error) throw result.error;
  if (result.status !== 0) throw new Error((result.stderr || result.stdout || `exit ${result.status}`).trim().slice(-800));
  return result.stdout;
}

const appleBinary = path.join(TOOLS, "apple-dictation");
const whisperModel = path.join(TOOLS, "ggml-large-v3-turbo.bin");

function appleEngine(name: string, withVocabulary: boolean): Engine {
  return {
    name,
    local: true,
    unavailable: () =>
      process.platform !== "darwin"
        ? "Apple's recognizer only runs on macOS."
        : existsSync(appleBinary)
          ? null
          : "Run setup.sh to build the Apple helper.",
    transcribe: async (_wav, original, vocabulary) =>
      run(appleBinary, withVocabulary ? [original, vocabulary.join("|")] : [original]).trim(),
  };
}

export const ENGINES: Engine[] = [
  appleEngine("Apple, with vocabulary", true),
  appleEngine("Apple, no vocabulary", false),
  {
    name: "Whisper large-v3-turbo, with prompt",
    local: true,
    unavailable: () =>
      !(which("whisper-cli") || which("whisper-cpp"))
        ? "whisper.cpp is not installed. Run setup.sh."
        : existsSync(whisperModel)
          ? null
          : "The Whisper model is missing. Run setup.sh.",
    transcribe: async (wav, _original, vocabulary) => {
      const binary = which("whisper-cli") ?? which("whisper-cpp")!;
      // Whisper treats the prompt as text that came before; listing the names nudges spelling.
      const prompt = `Wedding notes mentioning ${vocabulary.join(", ")}.`;
      return run(binary, ["-m", whisperModel, "-f", wav, "-l", "en", "-nt", "-np", "--prompt", prompt]).replace(/\s+/g, " ").trim();
    },
  },
  {
    name: "Parakeet v3 (no vocabulary support)",
    local: true,
    unavailable: () => (which("parakeet-mlx") ? null : "parakeet-mlx is not installed. Run setup.sh."),
    transcribe: async (wav) => {
      const out = path.join(os.tmpdir(), `parakeet-${process.pid}`);
      await mkdir(out, { recursive: true });
      run(which("parakeet-mlx")!, [wav, "--output-format", "txt", "--output-dir", out]);
      return (await readFile(path.join(out, `${path.parse(wav).name}.txt`), "utf8")).replace(/\s+/g, " ").trim();
    },
  },
  {
    name: "ElevenLabs Scribe v3, with keyterms (cloud baseline)",
    local: false,
    unavailable: () => (process.env.ELEVENLABS_API_KEY ? null : "No ELEVENLABS_API_KEY in .env.local."),
    transcribe: async (_wav, original, vocabulary) => {
      const { ElevenLabsProvider } = await import("@/lib/transcription/elevenlabs");
      const bytes = await readFile(original);
      const mimeType = { ".m4a": "audio/mp4", ".mp3": "audio/mpeg", ".wav": "audio/wav", ".webm": "audio/webm" }[path.extname(original).toLowerCase()] ?? "audio/mp4";
      // The provider asks ElevenLabs to delete its copy after transcribing, as the app does.
      return (await new ElevenLabsProvider().transcribe({ bytes, mimeType, keyterms: vocabulary })).text;
    },
  },
];

/* ---------------------------------------------------------------- run */

export interface ClipResult {
  clip: string;
  style: Clip["style"];
  transcript: string;
  seconds: number;
  right: string[];
  wrong: string[];
  wer: number | null;
  error?: string;
}

export interface EngineResult {
  engine: string;
  local: boolean;
  skipped?: string;
  clips: ClipResult[];
}

const AUDIO = [".m4a", ".wav", ".mp3", ".webm", ".aiff", ".caf"];

/** Finds clip-01.m4a (or .wav, .mp3…) for each clip. */
export async function findRecordings(folder: string): Promise<Map<string, string>> {
  const found = new Map<string, string>();
  if (!existsSync(folder)) return found;
  for (const file of await readdir(folder)) {
    const { name, ext } = path.parse(file);
    if (AUDIO.includes(ext.toLowerCase()) && CLIPS.some((c) => c.id === name)) found.set(name, path.join(folder, file));
  }
  return found;
}

/** 16 kHz mono WAV for Whisper and Parakeet, using macOS's built-in afconvert. */
function toWav(source: string, folder: string): string {
  const target = path.join(folder, `${path.parse(source).name}.wav`);
  run("afconvert", ["-f", "WAVE", "-d", "LEI16@16000", "-c", "1", source, target]);
  return target;
}

export async function runComparison(options: {
  recordings: string;
  outDir: string;
  engines?: Engine[];
  convert?: (source: string, folder: string) => string;
}): Promise<{ folder: string; results: EngineResult[]; missing: string[] }> {
  const recordings = await findRecordings(options.recordings);
  const missing = CLIPS.filter((c) => !recordings.has(c.id)).map((c) => c.id);
  const folder = path.join(options.outDir, new Date().toISOString().replace(/[:.]/g, "-"));
  const wavs = path.join(folder, "wav");
  await mkdir(wavs, { recursive: true });
  const convert = options.convert ?? toWav;
  const clips = CLIPS.filter((c) => recordings.has(c.id)).map((clip) => {
    const original = recordings.get(clip.id)!;
    return { clip, original, wav: convert(original, wavs) };
  });

  const results: EngineResult[] = [];
  for (const engine of options.engines ?? ENGINES) {
    const reason = engine.unavailable();
    if (reason) {
      results.push({ engine: engine.name, local: engine.local, skipped: reason, clips: [] });
      continue;
    }
    const engineResult: EngineResult = { engine: engine.name, local: engine.local, clips: [] };
    for (const { clip, original, wav } of clips) {
      const started = performance.now();
      let transcript = "";
      let error: string | undefined;
      try {
        transcript = await engine.transcribe(wav, original, VOCABULARY);
      } catch (cause) {
        error = (cause as Error).message;
      }
      const seconds = (performance.now() - started) / 1000;
      const { right, wrong } = scoreTerms(clip.terms, transcript);
      engineResult.clips.push({
        clip: clip.id,
        style: clip.style,
        transcript,
        seconds: Math.round(seconds * 100) / 100,
        right,
        wrong,
        wer: clip.style === "natural" || error ? null : Math.round(wordErrorRate(clip.script, transcript) * 1000) / 1000,
        ...(error ? { error } : {}),
      });
    }
    results.push(engineResult);
  }

  await writeFile(path.join(folder, "results.json"), `${JSON.stringify({ missing, results }, null, 2)}\n`);
  await writeFile(path.join(folder, "results.md"), report(results, missing));
  return { folder, results, missing };
}

/* ------------------------------------------------------------- report */

const median = (values: number[]) => {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  const value = sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
  return Math.round(value * 100) / 100;
};

export function report(results: EngineResult[], missing: string[]): string {
  const lines = ["# Transcription comparison", ""];
  if (missing.length) lines.push(`Not recorded, so not scored: ${missing.join(", ")}.`, "");
  lines.push(
    "Names right is the score that matters: a misspelled name in a draft is a factual error.",
    "Speed is the median per clip; the first clip of each engine includes loading the model.",
    "",
    "| Engine | Stays on the Mac | Names right | With music | Natural speech | Word error rate (read clips) | Seconds per clip |",
    "| --- | --- | --- | --- | --- | --- | --- |",
  );
  for (const r of results) {
    if (r.skipped) {
      lines.push(`| ${r.engine} | ${r.local ? "yes" : "no"} | skipped: ${r.skipped} | | | | |`);
      continue;
    }
    const tally = (filter: (c: ClipResult) => boolean) => {
      const chosen = r.clips.filter(filter);
      const right = chosen.reduce((n, c) => n + c.right.length, 0);
      const total = chosen.reduce((n, c) => n + c.right.length + c.wrong.length, 0);
      return total ? `${right}/${total}` : "–";
    };
    const wers = r.clips.filter((c) => c.wer !== null).map((c) => c.wer!);
    const wer = wers.length ? `${Math.round((wers.reduce((a, b) => a + b, 0) / wers.length) * 1000) / 10}%` : "–";
    const speed = median(r.clips.filter((c) => !c.error).map((c) => c.seconds));
    const errors = r.clips.filter((c) => c.error).length;
    lines.push(
      `| ${r.engine} | ${r.local ? "yes" : "no"} | **${tally(() => true)}** | ${tally((c) => c.style === "read-with-music")} | ${tally((c) => c.style === "natural")} | ${wer} | ${speed ?? "–"}${errors ? ` (${errors} failed)` : ""} |`,
    );
  }
  lines.push("", "## Names each engine got wrong", "");
  for (const r of results.filter((x) => !x.skipped)) {
    const wrong = r.clips.flatMap((c) => c.wrong.map((term) => `${term} (${c.clip})`));
    lines.push(`**${r.engine}:** ${wrong.length ? wrong.join(", ") : "none"}`, "");
  }
  lines.push("## Transcripts", "");
  for (const r of results.filter((x) => !x.skipped)) {
    lines.push(`### ${r.engine}`, "");
    for (const c of r.clips) lines.push(`- **${c.clip}**: ${c.error ? `FAILED: ${c.error}` : c.transcript || "(empty)"}`);
    lines.push("");
  }
  return `${lines.join("\n")}\n`;
}
