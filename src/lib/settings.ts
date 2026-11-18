import { promises as fs } from "node:fs";
import path from "node:path";
import { badRequest } from "./errors";
import { dataDir, writeJsonAtomic } from "./store";
import type { TranscriptionSetting } from "./transcription/provider";

/** Settings for this installation of the app, shared by every creator. */
export interface AppSettings {
  transcription: TranscriptionSetting;
}

const DEFAULTS: AppSettings = { transcription: "auto" };
const SETTINGS: TranscriptionSetting[] = ["auto", "local", "cloud"];
const file = () => path.join(dataDir(), "settings.json");

export async function getSettings(): Promise<AppSettings> {
  try {
    const saved = JSON.parse(await fs.readFile(file(), "utf8")) as Partial<AppSettings>;
    return {
      transcription: SETTINGS.includes(saved.transcription as TranscriptionSetting)
        ? (saved.transcription as TranscriptionSetting)
        : DEFAULTS.transcription,
    };
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return { ...DEFAULTS };
    throw error;
  }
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
    await writeJsonAtomic(file(), settings);
    return settings;
  });
  queue = next.catch(() => undefined);
  return next;
}
