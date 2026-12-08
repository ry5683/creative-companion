import { getProvider, type AIImage, type AIProvider } from "./ai/provider";
import { activeProfile } from "./brandVoice";
import { getCreator } from "./creators";
import { countNewShoot, requireOutputs } from "./billing/plan";
import { badRequest } from "./errors";
import { readSavedGallery } from "./gallery";
import { readPastMonth } from "./throwback";
import { PLANS, type PlanId } from "./plans";
import { cleanSeen } from "./seen";
import { namesFromNote } from "./shootNames";
import { applyPatch } from "./service";
import { createProject, listProjects, getProject, readPhoto, updateProject } from "./store";
import { OUTPUT_KINDS, type OutputKind, type Project } from "./types";

/**
 * New shoot, made in the browser: the way in for anything that doesn't come
 * from Lightroom Classic or DaVinci Resolve. The shoot is made with what the
 * photographer said about it (who it's for, what to make, a note), then the
 * photos are added one by one from the browser, as on the shoot page.
 */

/** A short, plain name, as the photographer might give a folder. */
const MAX_NAME = 120;
const MAX_CLIENT = 80;
const MAX_NOTE = 4000;
/** Photos sent with a name request: small copies, to stay well inside one request. */
export const NAME_PHOTOS = 6;
const MAX_NAME_IMAGE_BYTES = 60 * 1024;

const clean = (value: unknown, max: number): string =>
  typeof value === "string" ? value.replace(/[<>]/g, "").replace(/\s+/g, " ").trim().slice(0, max) : "";

/** Only the drafts the app can write, each once, in the app's order. */
export function readMake(value: unknown): OutputKind[] {
  if (!Array.isArray(value)) return [];
  const asked = new Set(value.filter((v): v is OutputKind => (OUTPUT_KINDS as readonly unknown[]).includes(v)));
  return OUTPUT_KINDS.filter((k) => asked.has(k));
}

export interface NewShoot {
  name: string;
  creatorId?: string;
  /** Empty for the photographer's own work. */
  client?: unknown;
  make?: unknown;
  note?: { text?: unknown; source?: unknown; transcription?: unknown };
  /** The client gallery it was started from (lib/gallery.ts). */
  gallery?: unknown;
  /** A past shoot shared as a throwback: the month it happened, "YYYY-MM" (lib/throwback.ts). */
  throwbackWhen?: unknown;
  /** The photographer's plan: what it can make, and its shoots a month are counted. */
  plan?: PlanId;
}

/**
 * Makes the shoot with its client (a confirmed detail: drafts may name the
 * client), its note and what to make. Photos are added afterwards.
 */
export async function createShoot(input: NewShoot): Promise<Project> {
  let make = readMake(input.make);
  if (input.make !== undefined && make.length === 0) throw badRequest("Pick at least one thing to make.");
  // A shoot that doesn't say (one from Lightroom or Resolve) makes the usual social post and blog
  // post; on a plan without blog posts, just the social post.
  if (make.length === 0 && input.plan && !PLANS[input.plan].outputs.includes("blog")) make = ["carousel"];
  const client = clean(input.client, MAX_CLIENT);
  const note = typeof input.note?.text === "string" ? input.note.text.trim().slice(0, MAX_NOTE) : "";
  const throwbackWhen = input.throwbackWhen === undefined || input.throwbackWhen === "" ? null : readPastMonth(input.throwbackWhen);
  if (input.throwbackWhen !== undefined && input.throwbackWhen !== "" && !throwbackWhen) throw badRequest("Pick the month the shoot happened, no later than this month.");
  if (input.plan) requireOutputs(make, input.plan);
  // Counted last, once the request is known to be good, so a mistake doesn't use up a shoot.
  await countNewShoot();
  const project = await createProject(clean(input.name, MAX_NAME), input.creatorId);
  if (client || note) {
    await applyPatch(project.id, {
      ...(client ? { details: [{ label: "Client", value: client }] } : {}),
      ...(note
        ? {
            notes: [
              {
                text: note,
                source: input.note?.source === "voice" ? "voice" : "manual",
                transcription: input.note?.transcription,
              },
            ],
          }
        : {}),
    });
  }
  const gallery = readSavedGallery(input.gallery);
  if (make.length === 0 && !gallery && !throwbackWhen) return getProject(project.id);
  return updateProject(project.id, (p) => {
    if (make.length) p.make = make;
    if (gallery) p.gallery = gallery;
    if (throwbackWhen) p.throwbackOf = { name: p.name, when: throwbackWhen };
  });
}

/* ------------------------------------------------------------ what he sees */

const SEEN_RULE = `"seen": for each photo, in order, up to 3 plain nouns for things clearly visible in it, like "cat", "bicycle" or "coffee cup". No people's names, no adjectives.`;

export const SEEN_SYSTEM = `You look at a photographer's photos and name what is in each one, plainly.
${SEEN_RULE}
Reply with JSON only: {"seen":[["noun","noun"],["noun"]]}`;

function parseJson(raw: string): Record<string, unknown> {
  const text = raw.replace(/^```(json)?|```$/gm, "");
  try {
    const parsed: unknown = JSON.parse(text.slice(text.indexOf("{"), text.lastIndexOf("}") + 1));
    return typeof parsed === "object" && parsed !== null && !Array.isArray(parsed) ? (parsed as Record<string, unknown>) : {};
  } catch {
    return {};
  }
}

function readSeenList(value: unknown, count: number): string[][] {
  const list = Array.isArray(value) ? value : [];
  return Array.from({ length: count }, (_, i) => cleanSeen(list[i]));
}

/**
 * Notes what is in each photo that hasn't been looked at yet, so the
 * companion can react to it on screen. One small call; none when every
 * photo has been seen.
 */
export async function seeShoot(projectId: string, options: { provider?: AIProvider } = {}): Promise<Project> {
  const project = await getProject(projectId);
  const unseen = project.photos.filter((p) => !p.seen).slice(0, 12);
  if (unseen.length === 0) return project;
  const images: AIImage[] = [];
  for (const [index, photo] of unseen.entries()) {
    const { bytes, mimeType } = await readPhoto(projectId, photo.id, "thumb");
    images.push({ label: `${index + 1}`, mimeType, base64: bytes.toString("base64") });
  }
  const provider = options.provider ?? (await getProvider());
  const reply = await provider.complete({
    kind: "seen",
    // A short judgment: the small model does it as well, for a fraction of the cost.
    size: "small",
    system: SEEN_SYSTEM,
    user: `There ${images.length === 1 ? "is 1 photo" : `are ${images.length} photos`}, numbered in order.`,
    images,
    effort: "low",
  });
  const seen = readSeenList(parseJson(reply).seen, unseen.length);
  return updateProject(projectId, (p) => {
    unseen.forEach((photo, i) => {
      const current = p.photos.find((x) => x.id === photo.id);
      // An empty list still counts as looked at, so it isn't asked again.
      if (current && !current.seen) current.seen = seen[i];
    });
  });
}

/* ------------------------------------------------------------------ names */

export interface NameRequest {
  creatorId?: string;
  note?: unknown;
  client?: unknown;
  /** Names the photographer turned down. */
  declined?: unknown;
  /** Small JPEG copies of the first photos, base64, in order. */
  photos?: unknown;
}

export interface NameReply {
  names: string[];
  why: string;
  /** What is in each photo sent, in order (for the companion). */
  seen: string[][];
}

export const NAMES_SYSTEM = `You suggest names for a photographer's shoot, the way they would name it themselves: like a folder name they'd really use.
Rules: 2 to 5 words each. Specific to what is actually in the photos or the note (subject, place, moment). Three clearly different angles. Match how they've named earlier shoots, when there are any. No clichés ("Golden moments", "Captured", "Magic"), no emoji, no quotes, no dates unless the note has one. Never invent names of people or places.
Also: ${SEEN_RULE}
Reply with JSON only: {"names":["","",""],"why":"one short sentence to them on what the first name is based on","seen":[["noun"]]}`;

function readImages(value: unknown): AIImage[] {
  if (!Array.isArray(value)) return [];
  const out: AIImage[] = [];
  for (const item of value.slice(0, NAME_PHOTOS)) {
    if (typeof item !== "string") continue;
    const base64 = item.replace(/^data:image\/jpeg;base64,/, "");
    if (!/^[A-Za-z0-9+/]+={0,2}$/.test(base64) || base64.length > (MAX_NAME_IMAGE_BYTES * 4) / 3 + 4) {
      throw badRequest("Those photos are too large to look at for a name.");
    }
    // A JPEG starts FF D8 FF ("/9j/" in base64).
    if (!base64.startsWith("/9j/")) throw badRequest("Photos for a name must be JPEG.");
    out.push({ label: `${out.length + 1}`, mimeType: "image/jpeg", base64 });
  }
  return out;
}

/**
 * Three names for a shoot that isn't made yet, from a few small photos, the
 * note, and the names of the photographer's earlier shoots. Also says what
 * is in each photo, so that needn't be asked again once the shoot is made.
 */
export async function suggestNames(request: NameRequest, options: { provider?: AIProvider } = {}): Promise<NameReply> {
  const creatorId = typeof request.creatorId === "string" ? request.creatorId : undefined;
  const creator = await getCreator(creatorId ?? "studio");
  const note = typeof request.note === "string" ? request.note.trim().slice(0, 800) : "";
  const client = clean(request.client, MAX_CLIENT);
  const declined = Array.isArray(request.declined) ? request.declined.map((d) => clean(d, 40)).filter(Boolean).slice(0, 20) : [];
  const images = readImages(request.photos);
  if (images.length === 0 && !note) throw badRequest("Add a photo or a note first, so he has something to go on.");

  const earlier = (await listProjects())
    .filter((p) => p.creatorId === creator.id && !p.sample)
    .slice(0, 12)
    .map((p) => p.name);
  const voice = await activeProfile(creator.id);
  const user = [
    `You're shown ${images.length === 0 ? "no photos" : images.length === 1 ? "1 photo" : `${images.length} photos`}, numbered in order.`,
    client ? `It's client work for "${client}".` : "It's their own work.",
    `Their note: ${note || "(none)"}`,
    earlier.length ? `Their earlier shoots: ${earlier.map((n) => `"${n}"`).join(", ")}.` : "",
    voice?.vocabulary ? `How they write: ${voice.vocabulary.slice(0, 400)}` : "",
    declined.length ? `They turned down: ${declined.map((d) => `"${d}"`).join(", ")}. Go a different way.` : "",
  ]
    .filter(Boolean)
    .join("\n");

  const provider = options.provider ?? (await getProvider());
  const reply = parseJson(await provider.complete({ kind: "names", system: NAMES_SYSTEM, user, images, effort: "low", size: "small" }));
  const names = (Array.isArray(reply.names) ? reply.names : [])
    .map((n) => clean(n, 40).replace(/^["“']|["”']$/g, ""))
    .filter((n) => n && !declined.includes(n));
  const unique = [...new Set(names)].slice(0, 3);
  if (unique.length === 0) {
    return { names: namesFromNote(note, client, declined), why: "From your note.", seen: readSeenList(reply.seen, images.length) };
  }
  return { names: unique, why: clean(reply.why, 200), seen: readSeenList(reply.seen, images.length) };
}
