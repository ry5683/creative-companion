import { randomUUID } from "node:crypto";
import { badRequest } from "./errors";
import { cleanPlatforms, DEFAULT_PLATFORMS, PLATFORMS, type Platform } from "./platforms";
import { getStorage } from "./storage";
import type { TranscriptionSetting } from "./transcription/provider";
import { cleanWritingRules, DEFAULT_WRITING_RULES, type WritingRules } from "./writingRules";
import { readGoogleReviewLink } from "./testimonials";
import { cleanStandingAsks, MAX_STANDING_ASKS, readStandingAsk, type StandingAsk } from "./standingAsks";

/** Settings for this installation of the app, shared by every creator. */
export interface AppSettings {
  transcription: TranscriptionSetting;
  /** The platforms the social post is previewed for. Never empty. */
  platforms: Platform[];
  /** Emoji, hashtags, call to action and sign-off for every post (lib/writingRules.ts). */
  writing: WritingRules;
  /** Your Google review page, offered to clients after they leave kind words (lib/testimonials.ts). Empty when not set. */
  googleReview: string;
  /** When a Lightroom or Resolve export ends, the companion writes its posts right away (lib/exportDrafts.ts). On unless turned off. */
  exportDrafts: boolean;
  /** Standing asks: which posts to make for a kind of shoot (lib/standingAsks.ts). */
  standing: StandingAsk[];
}

const DEFAULTS: AppSettings = { transcription: "auto", platforms: DEFAULT_PLATFORMS, writing: DEFAULT_WRITING_RULES, googleReview: "", exportDrafts: true, standing: [] };
const SETTINGS: TranscriptionSetting[] = ["auto", "local", "cloud"];
const KEY = "settings.json";

export async function getSettings(): Promise<AppSettings> {
  const saved = await getStorage().readJson<Partial<AppSettings>>(KEY);
  if (!saved) return { ...DEFAULTS, platforms: [...DEFAULTS.platforms], writing: { ...DEFAULTS.writing }, standing: [] };
  return {
    transcription: SETTINGS.includes(saved.transcription as TranscriptionSetting)
      ? (saved.transcription as TranscriptionSetting)
      : DEFAULTS.transcription,
    platforms: cleanPlatforms(saved.platforms),
    writing: cleanWritingRules(saved.writing),
    googleReview: readGoogleReviewLink(saved.googleReview) ?? "",
    exportDrafts: saved.exportDrafts !== false,
    standing: cleanStandingAsks(saved.standing),
  };
}

let queue: Promise<unknown> = Promise.resolve();

/** Adds a standing ask ("always make a carousel and a blog for weddings"); one with the same words replaces the old one. */
export function addStandingAsk(raw: unknown): Promise<{ ask: StandingAsk; asks: StandingAsk[] }> {
  const ask = readStandingAsk(raw);
  if (!ask) throw badRequest("Say which posts to always make, like a social post and a blog post.");
  return changeStanding((list) => {
    const added: StandingAsk = { ...ask, id: randomUUID(), at: new Date().toISOString() };
    const kept = list.filter((a) => a.text.toLowerCase() !== ask.text.toLowerCase() && !(a.match === ask.match && sameKinds(a.make, ask.make)));
    return { list: [...kept, added].slice(-MAX_STANDING_ASKS), result: added };
  }).then(({ result, list }) => ({ ask: result, asks: list }));
}

/** Removes one standing ask by id. Removing one that's already gone is fine. */
export function removeStandingAsk(id: string): Promise<StandingAsk[]> {
  return changeStanding((list) => ({ list: list.filter((a) => a.id !== id), result: null })).then(({ list }) => list);
}

const sameKinds = (a: readonly string[], b: readonly string[]) => a.length === b.length && a.every((k) => b.includes(k));

function changeStanding<T>(change: (list: StandingAsk[]) => { list: StandingAsk[]; result: T }): Promise<{ list: StandingAsk[]; result: T }> {
  const next = queue.then(async () => {
    const settings = await getSettings();
    const { list, result } = change(settings.standing);
    settings.standing = list;
    await getStorage().writeJson(KEY, settings);
    return { list, result };
  });
  queue = next.catch(() => undefined);
  return next;
}

export function updateSettings(patch: Record<string, unknown>): Promise<AppSettings> {
  const next = queue.then(async () => {
    const settings = await getSettings();
    if (patch.transcription !== undefined) {
      const value = SETTINGS.find((s) => s === patch.transcription);
      if (!value) throw badRequest("Unknown transcription setting.");
      settings.transcription = value;
    }
    if (patch.platforms !== undefined) {
      const list = patch.platforms;
      if (!Array.isArray(list) || list.length === 0 || !list.every((p) => PLATFORMS.includes(p as Platform))) {
        throw badRequest("Choose at least one known platform.");
      }
      settings.platforms = cleanPlatforms(list);
    }
    if (patch.writing !== undefined) {
      if (!patch.writing || typeof patch.writing !== "object") throw badRequest("Send the writing rules as an object.");
      // A partial change keeps the rules it doesn't name.
      settings.writing = cleanWritingRules({ ...settings.writing, ...(patch.writing as object) });
    }
    if (patch.googleReview !== undefined) {
      const link = patch.googleReview === "" ? "" : readGoogleReviewLink(patch.googleReview);
      if (link === null) throw badRequest("Paste your review link from Google (it starts with https://g.page or https://search.google.com).");
      settings.googleReview = link;
    }
    if (patch.exportDrafts !== undefined) {
      if (typeof patch.exportDrafts !== "boolean") throw badRequest("Say true or false for writing exports' posts.");
      settings.exportDrafts = patch.exportDrafts;
    }
    await getStorage().writeJson(KEY, settings);
    return settings;
  });
  queue = next.catch(() => undefined);
  return next;
}
