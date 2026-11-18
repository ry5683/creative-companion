import { randomInt } from "node:crypto";
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { deflateSync } from "node:zlib";
import type { AIProvider } from "@/lib/ai/provider";
import { applyBrandVoicePatch, extractProfile, getBrandVoice } from "@/lib/brandVoice";
import { AppError } from "@/lib/errors";
import { createCreator, creatorDir } from "@/lib/creators";
import { blogToMarkdown, carouselToText } from "@/lib/drafts";
import { getLearning, recordFeedback } from "@/lib/learning";
import { applyPatch, generateDraft } from "@/lib/service";
import { addPhoto, createProject, getProject, writeJsonAtomic } from "@/lib/store";
import type { Preference, Project } from "@/lib/types";
import {
  BANNED_WORDS,
  CREATOR_NAME,
  LESSONS,
  SAMPLES,
  WEATHER_PATTERNS,
  WEDDING_A,
  WEDDING_B,
  type FictionalWedding,
} from "./fixtures";
import { editPass } from "./editPass";

/**
 * Does a lesson learned on one wedding help on a different one?
 *
 * Two fictional creators share the same samples and the same approved
 * brand voice profile. One of them gives feedback on wedding A; the other
 * gives none. Both then get wedding B, written from identical facts. The
 * only difference between the two versions of wedding B is what was
 * learned from A.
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
  /** Names and details from wedding A that appear in wedding B's writing. */
  fromWeddingA: string[];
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

/**
 * Writes the narrative, carousel and blog. With `edit`, each draft then
 * goes through the editor pass before the next is written, so the carousel
 * and blog build on the edited narrative.
 */
async function writeAll(
  project: Project,
  provider: AIProvider,
  arm: string,
  folder: string,
  failures: Unreadable[],
  edit?: { preferences: Preference[]; changes: Record<string, number> },
): Promise<Project> {
  for (const kind of ["narrative", "carousel", "blog"] as const) {
    await attempt(`${arm}-${kind}`, folder, failures, () => generateDraft(project.id, kind, { provider }));
    if (edit) {
      edit.changes[kind] = await attempt(`${arm}-${kind}-edit`, folder, failures, () =>
        editPass(project.id, kind, edit.preferences, provider),
      );
    }
    if (kind === "narrative") await applyPatch(project.id, { narrative: { approved: true } });
  }
  return getProject(project.id);
}

const REVIEW = `# Review sheet

Read version-1.md, version-2.md and version-3.md before opening the key
folder. All three are the same fictional wedding (Lena and Marcus), written
from identical facts by the same fictional studio voice. One knows nothing
from the other wedding; two learned from it in different ways.

| | 1 | 2 | 3 |
| --- | --- | --- | --- |
| Rank them: which would you publish first, second, third? | | | |
| States anything that did not happen? (list) | | | |

Why did you rank them that way? A line is enough.

Which do you think knew nothing from the other wedding?
`;

export async function runTransfer(options: { provider: AIProvider; outDir: string }): Promise<string> {
  const folder = path.join(options.outDir, new Date().toISOString().replace(/[:.]/g, "-"));
  process.env.CC_DATA_DIR = path.join(folder, "data");

  // One profile, written once, shared by all three creators.
  const learner = await seedCreator(`${CREATOR_NAME} (learns)`);
  const control = await seedCreator(`${CREATOR_NAME} (control)`);
  const editor = await seedCreator(`${CREATOR_NAME} (edited)`);
  const failures: Unreadable[] = [];
  await attempt("profile", folder, failures, () => extractProfile({ creatorId: learner, provider: options.provider }));
  await applyBrandVoicePatch({ approved: true }, learner);
  const voice = await getBrandVoice(learner);
  await writeJsonAtomic(path.join(creatorDir(control), "voice.json"), voice);
  await writeJsonAtomic(path.join(creatorDir(editor), "voice.json"), voice);

  // The learner gives feedback on wedding A.
  const a = await seedWedding(learner, WEDDING_A);
  const provider = options.provider;
  await attempt("wedding-a-narrative", folder, failures, () => generateDraft(a.id, "narrative", { provider }));
  for (const lesson of LESSONS.filter((l) => l.kind === "narrative")) {
    await recordFeedback(a.id, { kind: "narrative", component: "whole", verdict: "comment", text: lesson.text, scope: lesson.scope, appliesTo: lesson.appliesTo });
  }
  await applyPatch(a.id, { narrative: { approved: true } });
  await attempt("wedding-a-carousel", folder, failures, () => generateDraft(a.id, "carousel", { provider }));
  for (const lesson of LESSONS.filter((l) => l.kind === "carousel")) {
    await recordFeedback(a.id, { kind: "carousel", component: "whole", verdict: "comment", text: lesson.text, scope: lesson.scope, appliesTo: lesson.appliesTo });
  }

  // All three get wedding B:
  // - rules: the lessons go into the draft prompt, as the app does now
  // - control: no lessons at all
  // - edited: written with no lessons, then an editor applies them with the fewest changes
  const preferences = (await getLearning(learner)).preferences.filter((p) => p.status !== "retired");
  const editChanges: Record<string, number> = {};
  const arms = {
    rules: await writeAll(await seedWedding(learner, WEDDING_B), provider, "rules", folder, failures),
    control: await writeAll(await seedWedding(control, WEDDING_B), provider, "control", folder, failures),
    edited: await writeAll(await seedWedding(editor, WEDDING_B), provider, "edited", folder, failures, {
      preferences,
      changes: editChanges,
    }),
  };
  const order = shuffle(Object.keys(arms) as (keyof typeof arms)[]);
  for (const [index, arm] of order.entries()) {
    const p = arms[arm];
    await writeFile(
      path.join(folder, `version-${index + 1}.md`),
      `# Narrative\n\n${p.narrative?.text}\n\n# Instagram carousel\n\n${carouselToText(p)}\n\n# Blog post\n\n${blogToMarkdown(p)}\n`,
    );
  }
  await writeFile(path.join(folder, "review.md"), REVIEW);
  await mkdir(path.join(folder, "key"), { recursive: true });
  await writeFile(
    path.join(folder, "key", "key.json"),
    `${JSON.stringify(
      {
        ...Object.fromEntries(order.map((arm, index) => [`version-${index + 1}`, arm])),
        arms: {
          rules: "lessons from the other wedding put into the draft prompt (what the app does now)",
          control: "no lessons",
          edited: "written with no lessons, then an editor applied them with the fewest changes",
        },
        // How many parts the editor changed in each draft of the edited arm.
        editChanges,
        provider: options.provider.name,
        lessons: LESSONS,
        // Steps whose reply could not be read and were retried.
        unreadableReplies: failures,
        checks: { rules: runChecks(arms.rules), control: runChecks(arms.control), edited: runChecks(arms.edited) },
      },
      null,
      2,
    )}\n`,
  );
  return folder;
}
