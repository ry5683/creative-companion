import { badRequest } from "./errors";
import { cleanPlatforms, DEFAULT_PLATFORMS, PLATFORMS, type Platform } from "./platforms";
import { getStorage } from "./storage";
import type { TranscriptionSetting } from "./transcription/provider";

/** Settings for this installation of the app, shared by every creator. */
export interface AppSettings {
  transcription: TranscriptionSetting;
  /** The platforms the social post is previewed for. Never empty. */
  platforms: Platform[];
}

const DEFAULTS: AppSettings = { transcription: "auto", platforms: DEFAULT_PLATFORMS };
const SETTINGS: TranscriptionSetting[] = ["auto", "local", "cloud"];
const KEY = "settings.json";

export async function getSettings(): Promise<AppSettings> {
  const saved = await getStorage().readJson<Partial<AppSettings>>(KEY);
  if (!saved) return { ...DEFAULTS, platforms: [...DEFAULTS.platforms] };
  return {
    transcription: SETTINGS.includes(saved.transcription as TranscriptionSetting)
      ? (saved.transcription as TranscriptionSetting)
      : DEFAULTS.transcription,
    platforms: cleanPlatforms(saved.platforms),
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
    await getStorage().writeJson(KEY, settings);
    return settings;
  });
  queue = next.catch(() => undefined);
  return next;
}
