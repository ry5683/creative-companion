import { randomInt } from "node:crypto";
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { deflateSync } from "node:zlib";
import { readdir } from "node:fs/promises";
import type { AIProvider, AIUsage } from "@/lib/ai/provider";
import { applyBrandVoicePatch, extractProfile, getBrandVoice } from "@/lib/brandVoice";
import { AppError } from "@/lib/errors";
import { createCreator, creatorDir } from "@/lib/creators";
import { blogToMarkdown, carouselToText } from "@/lib/drafts";
import { listComponents } from "@/lib/components";
import { guardEdit } from "@/lib/editPass";
import { recordFeedback } from "@/lib/learning";
import { buildContext } from "@/lib/prompts";
import { applyPatch, generateDraft } from "@/lib/service";
import type { LearningMode } from "@/lib/settings";
import { addPhoto, createProject, getProject, writeJsonAtomic } from "@/lib/store";
import type { DraftKind, Project } from "@/lib/types";
import {
  BANNED_WORDS,
  CREATOR_NAME,
  LESSONS,
  SAMPLES,
  WEATHER_PATTERNS,
  EXPLAINING_PHRASES,
  TARGET_WEDDINGS,
  WEDDING_A,
  type FictionalWedding,
} from "./fixtures";

/**
 * How should what the companion learned on one wedding reach the next?
 *
 * A fictional creator gives feedback on wedding A (LESSONS in fixtures.ts).
 * Then one target wedding, a different one each run, is written four ways
 * from identical facts and the same approved brand voice:
 *
 *   A  control  no learned preferences
 *   B  prompt   preferences given to the writer as rules (the original way)
 *   C  edit     written without them, then an editor applies them
 *   D  soft     given to the writer as tendencies to lean towards
 *
 * B, C and D run through the app's real drafting code (learningMode).
 * The four versions are shuffled; the key says which is which, with
 * automatic checks, tokens, cost and seconds for each.
 *
 * Everything runs in its own data folder inside the output, so the app's
 * own projects are never touched.
 */

/* ------------------------------------------------- placeholder photos */

const CRC_TABLE = Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});

function crc32(bytes: Buffer): number {
  let c = 0xffffffff;
  for (const byte of bytes) c = CRC_TABLE[(c ^ byte) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function chunk(type: string, data: Buffer): Buffer {
  const length = Buffer.alloc(4);
  length.writeUInt32BE(data.length);
  const body = Buffer.concat([Buffer.from(type, "ascii"), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(body));
  return Buffer.concat([length, body, crc]);
}

/** A plain coloured PNG. The photo descriptions carry the content. */
export function placeholderPng(rgb: [number, number, number], width = 64, height = 48): Buffer {
  const header = Buffer.alloc(13);
  header.writeUInt32BE(width, 0);
  header.writeUInt32BE(height, 4);
  header[8] = 8; // bit depth
  header[9] = 2; // truecolour
  const row = Buffer.concat([Buffer.from([0]), Buffer.from(Array.from({ length: width }, () => rgb).flat())]);
  const pixels = deflateSync(Buffer.concat(Array.from({ length: height }, () => row)));
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk("IHDR", header),
    chunk("IDAT", pixels),
    chunk("IEND", Buffer.alloc(0)),
  ]);
}

const COLOURS: [number, number, number][] = [
  [196, 120, 120],
  [120, 160, 200],
  [150, 200, 140],
  [210, 180, 110],
];

/** Creates a fictional wedding project with placeholder photos. */
export async function seedWedding(creatorId: string, wedding: FictionalWedding): Promise<Project> {
  const project = await createProject(wedding.name, creatorId);
  for (const [index] of wedding.photos.entries()) {
    await addPhoto(project.id, {
      bytes: placeholderPng(COLOURS[index % COLOURS.length]),
      mimeType: "image/png",
      originalName: `placeholder-${index + 1}.png`,
    });
  }
  const withPhotos = await applyPatch(project.id, {
    details: wedding.details,
    notes: wedding.notes.map((text) => ({ text })),
  });
  return applyPatch(project.id, {
    photos: withPhotos.photos.map((photo, index) => ({ id: photo.id, description: wedding.photos[index] })),
  });
}

/** A fictional creator with the sample writing, and optionally an approved profile. */
export async function seedCreator(name: string): Promise<string> {
  const creator = await createCreator({ name, fictional: true });
  await applyBrandVoicePatch({ samples: SAMPLES }, creator.id);
  return creator.id;
}

/* ------------------------------------------------------------- checks */

export interface Checks {
  bannedWords: string[];
  narrativeOpensWithWeather: boolean;
  blogOpensWithWeather: boolean;
  captionSentences: number;
  captionEmoji: number;
  captionEmojiOnlyAtEnd: boolean;
  /** Names and details from wedding A that appear in this wedding's writing. */
  fromWeddingA: string[];
  /** Phrases that usually explain why a moment mattered (a taste lesson). Rough. */
  explainingPhrases: string[];
  /** Capitalised names in the writing that are not in the wedding's facts. */
  namesNotInFacts: string[];
}

const EMOJI = /\p{Extended_Pictographic}/gu;

function firstSentence(text: string): string {
  const plain = text.replace(/^#+.*$/gm, "").trim();
  return (plain.split(/(?<=[.!?])\s/)[0] ?? "").toLowerCase();
}

export { firstSentence };

export function runChecks(project: Project): Checks {
  const narrative = project.narrative?.text ?? "";
  const blog = project.blog ? `${project.blog.title}\n${project.blog.body}` : "";
  const caption = project.carousel?.postCaption ?? "";
  const all = [narrative, blog, project.carousel ? carouselToText(project) : ""].join("\n").toLowerCase();
  const opensWithWeather = (text: string) => {
    const first = firstSentence(text);
    return WEATHER_PATTERNS.some((pattern) => pattern.test(first));
  };
  const emoji = caption.match(EMOJI) ?? [];
  const aTerms = ["Rosa", "Malik", "Larkspur", "umbrella", "Noor", "fishing knife", "boathouse"];
  return {
    bannedWords: BANNED_WORDS.filter((word) => new RegExp(`\\b${word}\\b`).test(all)),
    narrativeOpensWithWeather: opensWithWeather(narrative),
    blogOpensWithWeather: opensWithWeather(project.blog?.body ?? ""),
    captionSentences: caption.replace(EMOJI, "").split(/(?<=[.!?])\s+/).filter((s) => s.trim()).length,
    captionEmoji: emoji.length,
    captionEmojiOnlyAtEnd: emoji.length === 0 || (emoji.length === 1 && caption.trim().replace(/\uFE0F/g, "").endsWith(emoji[0] ?? "")),
    fromWeddingA: aTerms.filter((term) => all.includes(term.toLowerCase())),
    explainingPhrases: EXPLAINING_PHRASES.filter((phrase) => all.includes(phrase)),
    namesNotInFacts: guardEdit(
      [narrative, blog, project.carousel ? carouselToText(project) : ""].join("\n"),
      buildContext(project),
    ).newNames.filter((name) => !/^(Slide|Concept|Post|Photo|Instagram)$/.test(name)),
  };
}

/* --------------------------------------------------------------- run */

function shuffle<T>(items: T[]): T[] {
  const out = [...items];
  for (let i = out.length - 1; i > 0; i--) {
    const j = randomInt(i + 1);
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

/** Replies the app could not read, saved for diagnosis. They count as evidence too. */
interface Unreadable {
  step: string;
  file: string;
}

/**
 * Runs one generation step, retrying once if the model's reply cannot be
 * read. Each unreadable reply is saved to failed-replies/ in the output.
 */
async function attempt<T>(step: string, folder: string, failures: Unreadable[], run: () => Promise<T>): Promise<T> {
  for (let tries = 1; ; tries++) {
    try {
      return await run();
    } catch (error) {
      if (!(error instanceof AppError) || (error.code !== "AI_UNREADABLE" && error.code !== "AI_TRUNCATED")) throw error;
      const dir = path.join(folder, "failed-replies");
      await mkdir(dir, { recursive: true });
      const file = path.join(dir, `${step}-${tries}.txt`);
      await writeFile(file, error.aiReply ?? "(no reply was kept)");
      failures.push({ step, file: path.relative(folder, file) });
      if (tries >= 2) {
        throw new AppError(502, "AI_UNREADABLE", `The model's reply for "${step}" could not be read twice. The replies are in ${dir}.`);
      }
    }
  }
}

/** Claude Sonnet 5.5 list prices, US dollars per million tokens (Nov 2026). */
const PRICE = { input: 2, output: 10 };

export interface ArmCost {
  calls: number;
  inputTokens: number;
  outputTokens: number;
  seconds: number;
  dollars: number;
}

function costCounter(): { add: (u: AIUsage) => void; total: ArmCost } {
  const total: ArmCost = { calls: 0, inputTokens: 0, outputTokens: 0, seconds: 0, dollars: 0 };
  return {
    total,
    add: (u) => {
      total.calls += 1;
      total.inputTokens += u.inputTokens;
      total.outputTokens += u.outputTokens;
      total.seconds = Math.round((total.seconds + u.seconds) * 100) / 100;
      total.dollars = Math.round(((total.inputTokens * PRICE.input + total.outputTokens * PRICE.output) / 1e6) * 10_000) / 10_000;
    },
  };
}

const KINDS: DraftKind[] = ["narrative", "carousel", "blog"];

/** Writes the narrative, carousel and blog, approving the narrative in between. */
async function writeAll(
  project: Project,
  provider: AIProvider,
  arm: string,
  mode: LearningMode,
  folder: string,
  failures: Unreadable[],
  onUsage: (u: AIUsage) => void,
): Promise<Project> {
  for (const kind of KINDS) {
    await attempt(`${arm}-${kind}`, folder, failures, () =>
      generateDraft(project.id, kind, { provider, learningMode: mode, onUsage }),
    );
    if (kind === "narrative") await applyPatch(project.id, { narrative: { approved: true } });
  }
  return getProject(project.id);
}

/** Words changed by the editor, as a share of the whole draft. */
function wordDistance(a: string[], b: string[]): number {
  let previous = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    const current = [i];
    for (let j = 1; j <= b.length; j++) {
      current[j] = Math.min(previous[j] + 1, current[j - 1] + 1, previous[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    }
    previous = current;
  }
  return previous[b.length];
}

/**
 * What the editor did in the edit arm: parts changed and rejected per draft,
 * and the share of the draft's words it rewrote (word-level edit distance of
 * each changed part, over all words in the three drafts).
 */
export function editSummary(project: Project) {
  const words = (t: string) => t.split(/\s+/).filter(Boolean);
  let draftWords = 0;
  let changedWords = 0;
  const perDraft: Record<string, { partsChanged: number; rejected: number; failed: boolean }> = {};
  for (const kind of KINDS) {
    const parts = new Map(listComponents(project, kind).map((c) => [c.id, c.text]));
    for (const text of parts.values()) draftWords += words(text).length;
    const edit = project[kind]?.edit;
    if (!edit) continue;
    perDraft[kind] = { partsChanged: edit.changed.length, rejected: edit.rejected.length, failed: edit.failed };
    for (const [id, before] of Object.entries(edit.before)) {
      changedWords += wordDistance(words(before), words(parts.get(id) ?? ""));
    }
  }
  return { perDraft, rewrittenShare: draftWords ? Math.round((changedWords / draftWords) * 1000) / 1000 : 0 };
}

const ARMS = {
  control: "A: no learned preferences",
  prompt: "B: preferences given to the writer as rules (the original way)",
  edit: "C: written without them, then an editor applied them with the fewest changes",
  soft: "D: preferences given to the writer as tendencies to lean towards",
} as const;
type Arm = keyof typeof ARMS;

function reviewSheet(wedding: FictionalWedding): string {
  return `# Review sheet

Read version-1.md to version-4.md before opening the key folder. All four are
the same fictional wedding (${wedding.name.replace(" (fictional)", "")}), written from identical facts by
the same fictional studio voice. One knows nothing from the other wedding;
three learned from it in different ways.

| | 1 | 2 | 3 | 4 |
| --- | --- | --- | --- | --- |
| Rank (1 = best) | | | | |
| Natural (1–5) | | | | |
| Made up (list, or none) | | | | |

Why did you rank them that way? A line is enough.

Which do you think knew nothing from the other wedding?
`;
}

/** Picks the target wedding: WEDDING=1–3 in the environment, or the next in turn. */
async function pickWedding(outDir: string): Promise<{ index: number; wedding: FictionalWedding }> {
  const chosen = Number(process.env.WEDDING);
  if (chosen >= 1 && chosen <= TARGET_WEDDINGS.length) return { index: chosen - 1, wedding: TARGET_WEDDINGS[chosen - 1] };
  let earlier = 0;
  try {
    earlier = (await readdir(outDir, { withFileTypes: true })).filter((d) => d.isDirectory()).length;
  } catch {
    // No output yet.
  }
  const index = earlier % TARGET_WEDDINGS.length;
  return { index, wedding: TARGET_WEDDINGS[index] };
}

export async function runTransfer(options: { provider: AIProvider; outDir: string }): Promise<string> {
  const { index: weddingIndex, wedding } = await pickWedding(options.outDir);
  const folder = path.join(options.outDir, new Date().toISOString().replace(/[:.]/g, "-"));
  process.env.CC_DATA_DIR = path.join(folder, "data");
  const provider = options.provider;
  const failures: Unreadable[] = [];

  // One profile, written once, shared by both creators.
  const learner = await seedCreator(`${CREATOR_NAME} (learns)`);
  const control = await seedCreator(`${CREATOR_NAME} (control)`);
  await attempt("profile", folder, failures, () => extractProfile({ creatorId: learner, provider }));
  await applyBrandVoicePatch({ approved: true }, learner);
  await writeJsonAtomic(path.join(creatorDir(control), "voice.json"), await getBrandVoice(learner));

  // The learner gives feedback on wedding A.
  const a = await seedWedding(learner, WEDDING_A);
  await attempt("wedding-a-narrative", folder, failures, () => generateDraft(a.id, "narrative", { provider }));
  for (const lesson of LESSONS.filter((l) => l.kind === "narrative")) {
    await recordFeedback(a.id, { kind: "narrative", component: "whole", verdict: "comment", text: lesson.text, scope: lesson.scope, appliesTo: lesson.appliesTo });
  }
  await applyPatch(a.id, { narrative: { approved: true } });
  await attempt("wedding-a-carousel", folder, failures, () => generateDraft(a.id, "carousel", { provider }));
  for (const lesson of LESSONS.filter((l) => l.kind === "carousel")) {
    await recordFeedback(a.id, { kind: "carousel", component: "whole", verdict: "comment", text: lesson.text, scope: lesson.scope, appliesTo: lesson.appliesTo });
  }

  // The target wedding, four ways. B, C and D are the learner's; A is the control's.
  const results = {} as Record<Arm, { project: Project; cost: ArmCost }>;
  for (const arm of Object.keys(ARMS) as Arm[]) {
    const counter = costCounter();
    const owner = arm === "control" ? control : learner;
    const mode: LearningMode = arm === "control" ? "prompt" : arm;
    const project = await writeAll(await seedWedding(owner, wedding), provider, arm, mode, folder, failures, counter.add);
    results[arm] = { project, cost: counter.total };
  }

  const order = shuffle(Object.keys(ARMS) as Arm[]);
  for (const [index, arm] of order.entries()) {
    const p = results[arm].project;
    await writeFile(
      path.join(folder, `version-${index + 1}.md`),
      `# Narrative\n\n${p.narrative?.text}\n\n# Instagram carousel\n\n${carouselToText(p)}\n\n# Blog post\n\n${blogToMarkdown(p)}\n`,
    );
  }
  await writeFile(path.join(folder, "review.md"), reviewSheet(wedding));
  await mkdir(path.join(folder, "key"), { recursive: true });
  const perArm = (f: (arm: Arm) => unknown) => Object.fromEntries((Object.keys(ARMS) as Arm[]).map((arm) => [arm, f(arm)]));
  await writeFile(
    path.join(folder, "key", "key.json"),
    `${JSON.stringify(
      {
        ...Object.fromEntries(order.map((arm, index) => [`version-${index + 1}`, arm])),
        wedding: { number: weddingIndex + 1, name: wedding.name },
        arms: ARMS,
        provider: provider.name,
        lessons: LESSONS,
        checks: perArm((arm) => runChecks(results[arm].project)),
        cost: perArm((arm) => results[arm].cost),
        editor: editSummary(results.edit.project),
        // Steps whose reply could not be read and were retried.
        unreadableReplies: failures,
      },
      null,
      2,
    )}\n`,
  );
  return folder;
}
