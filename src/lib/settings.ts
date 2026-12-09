import { badRequest } from "./errors";
import { cleanPlatforms, DEFAULT_PLATFORMS, PLATFORMS, type Platform } from "./platforms";
import { getStorage } from "./storage";
import type { TranscriptionSetting } from "./transcription/provider";
import { cleanWritingRules, DEFAULT_WRITING_RULES, type WritingRules } from "./writingRules";
import { readGoogleReviewLink } from "./testimonials";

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
}

const DEFAULTS: AppSettings = { transcription: "auto", platforms: DEFAULT_PLATFORMS, writing: DEFAULT_WRITING_RULES, googleReview: "", exportDrafts: true };
const SETTINGS: TranscriptionSetting[] = ["auto", "local", "cloud"];
const KEY = "settings.json";

export async function getSettings(): Promise<AppSettings> {
  const saved = await getStorage().readJson<Partial<AppSettings>>(KEY);
  if (!saved) return { ...DEFAULTS, platforms: [...DEFAULTS.platforms], writing: { ...DEFAULTS.writing } };
  return {
    transcription: SETTINGS.includes(saved.transcription as TranscriptionSetting)
      ? (saved.transcription as TranscriptionSetting)
      : DEFAULTS.transcription,
    platforms: cleanPlatforms(saved.platforms),
    writing: cleanWritingRules(saved.writing),
    googleReview: readGoogleReviewLink(saved.googleReview) ?? "",
    exportDrafts: saved.exportDrafts !== false,
  };
}

let queue: Promise<unknown> = Promise.resolve();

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
