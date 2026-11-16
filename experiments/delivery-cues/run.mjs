#!/usr/bin/env node
/**
 * Delivery-cue experiment (B1). Separate from the main application.
 *
 * Question: does telling the writing model where the speaker laughed or
 * paused produce a better narrative than the transcript alone?
 *
 *   A   transcript only
 *   B1  transcript + observations of delivery (sounds and silences)
 *
 * Both versions get identical facts and instructions. They are written to
 * files in a random order so they can be judged without knowing which is
 * which. key.json says which is which; open it last.
 *
 * Usage:
 *   node experiments/delivery-cues/run.mjs --audio <file> [--details <file>]
 *   node experiments/delivery-cues/run.mjs --sample        (no keys, no network)
 */
import { randomInt } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { deriveCues, transcriptText } from "./cues.mjs";

const HERE = import.meta.dirname;
const API = "https://api.elevenlabs.io/v1/speech-to-text";

const SYSTEM = `You help a wedding photographer draft a short narrative of a wedding day from their own spoken notes. The photographer reviews and edits everything before it is used.

Rules:
1. Use only what the confirmed details and the notes say. Never invent names, places, vendors, numbers, events, feelings or memories.
2. Describe a feeling only if the notes state it in words.
3. Write about the day, not about the photographer recording notes.
4. Say each idea once. If there is little material, write less.
5. Reply with the narrative only, in plain paragraphs.`;

const CUE_RULES = `Delivery observations follow. A machine detected these sounds and silences in the recording of the notes. They are not facts about the wedding and they are not evidence of what anyone felt. You may use them only to judge which moments the speaker lingered on. Never mention them, and never describe anyone's feelings because of them.`;

function parseArgs(argv) {
  const args = {};
  for (let index = 0; index < argv.length; index++) {
    const name = argv[index];
    if (name === "--sample") args.sample = true;
    else if (name.startsWith("--")) args[name.slice(2)] = argv[++index];
  }
  return args;
}

async function transcribe(audioPath, apiKey) {
  const bytes = await readFile(audioPath);
  const form = new FormData();
  form.append("model_id", process.env.ELEVENLABS_STT_MODEL || "scribe_v3");
  form.append("tag_audio_events", "true");
  form.append("timestamps_granularity", "word");
  form.append("file", new Blob([bytes]), path.basename(audioPath));
  const response = await fetch(API, { method: "POST", headers: { "xi-api-key": apiKey }, body: form });
  if (!response.ok) throw new Error(`ElevenLabs returned ${response.status}.`);
  const body = await response.json();
  let deleted = false;
  if (body.transcription_id) {
    const removal = await fetch(`${API}/transcripts/${encodeURIComponent(body.transcription_id)}`, {
      method: "DELETE",
      headers: { "xi-api-key": apiKey },
    }).catch(() => null);
    deleted = Boolean(removal?.ok);
  }
  return { words: body.words ?? [], deleted };
}

async function write(prompt) {
  const { default: Anthropic } = await import("@anthropic-ai/sdk");
  const client = new Anthropic();
  const message = await client.messages.create({
    model: process.env.ANTHROPIC_MODEL || "claude-sonnet-5-5",
    max_tokens: 1500,
    system: SYSTEM,
    messages: [{ role: "user", content: prompt }],
  });
  return message.content.filter((block) => block.type === "text").map((block) => block.text).join("").trim();
}

const args = parseArgs(process.argv.slice(2));
if (!args.sample && !args.audio) {
  console.error("Give a recording with --audio <file>, or try --sample.");
  process.exit(1);
}
try {
  process.loadEnvFile(path.resolve(".env.local"));
} catch {
  // No .env.local; rely on the environment.
}

let words;
if (args.sample) {
  words = JSON.parse(await readFile(path.join(HERE, "sample-words.json"), "utf8"));
} else {
  if (!process.env.ELEVENLABS_API_KEY) throw new Error("ELEVENLABS_API_KEY is not set.");
  const result = await transcribe(args.audio, process.env.ELEVENLABS_API_KEY);
  words = result.words;
  console.log(result.deleted ? "ElevenLabs confirmed deleting its transcript." : "ElevenLabs did NOT confirm deleting its transcript. Remove it in your account history.");
}

const details = args.details ? (await readFile(args.details, "utf8")).trim() : "";
const transcript = transcriptText(words);
const cues = deriveCues(words);
if (!transcript) throw new Error("No speech was found in the recording.");

const base = `${details ? `Confirmed details:\n${details}\n\n` : ""}The photographer's spoken notes, transcribed:\n${transcript}`;
const prompts = {
  A: `${base}\n\nWrite the narrative.`,
  B1: `${base}\n\n${CUE_RULES}\n${cues.map((cue) => `- ${cue.text}`).join("\n") || "- None detected."}\n\nWrite the narrative.`,
};

const stamp = new Date().toISOString().replace(/[:.]/g, "-");
const out = path.join(HERE, "output", stamp);
await mkdir(out, { recursive: true });
await writeFile(path.join(out, "transcript.txt"), `${transcript}\n`);
await writeFile(path.join(out, "cues.json"), `${JSON.stringify(cues, null, 2)}\n`);
await writeFile(path.join(out, "prompt-A.txt"), `${prompts.A}\n`);
await writeFile(path.join(out, "prompt-B1.txt"), `${prompts.B1}\n`);

if (args.sample || !process.env.ANTHROPIC_API_KEY) {
  console.log(`Wrote transcript, ${cues.length} observations and both prompts to ${out}`);
  console.log(args.sample ? "Sample run: nothing was sent anywhere." : "ANTHROPIC_API_KEY is not set, so no narratives were written.");
} else {
  const [a, b1] = await Promise.all([write(prompts.A), write(prompts.B1)]);
  const order = randomInt(2) === 0 ? ["A", "B1"] : ["B1", "A"];
  const text = { A: a, B1: b1 };
  await writeFile(path.join(out, "version-1.md"), `${text[order[0]]}\n`);
  await writeFile(path.join(out, "version-2.md"), `${text[order[1]]}\n`);
  await writeFile(path.join(out, "key.json"), `${JSON.stringify({ "version-1": order[0], "version-2": order[1] }, null, 2)}\n`);
  console.log(`Wrote version-1.md and version-2.md to ${out}`);
  console.log(`${cues.length} delivery observations were given to one version. Read both before opening key.json.`);
}
