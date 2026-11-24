import { badRequest } from "./errors";
import { getStorage } from "./storage";
import type { TranscriptionSetting } from "./transcription/provider";

/** Settings for this installation of the app, shared by every creator. */
export interface AppSettings {
  transcription: TranscriptionSetting;
}

const DEFAULTS: AppSettings = { transcription: "auto" };
const SETTINGS: TranscriptionSetting[] = ["auto", "local", "cloud"];
const KEY = "settings.json";

export async function getSettings(): Promise<AppSettings> {
  const saved = await getStorage().readJson<Partial<AppSettings>>(KEY);
  if (!saved) return { ...DEFAULTS };
  return {
    transcription: SETTINGS.includes(saved.transcription as TranscriptionSetting)
      ? (saved.transcription as TranscriptionSetting)
      : DEFAULTS.transcription,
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
    await getStorage().writeJson(KEY, settings);
    return settings;
  });
  queue = next.catch(() => undefined);
  return next;
}
