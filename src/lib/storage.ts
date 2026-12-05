import { promises as fs } from "node:fs";
import path from "node:path";
import { randomUUID } from "node:crypto";
import { AsyncLocalStorage } from "node:async_hooks";
import { AppError } from "./errors";

/**
 * Where the app keeps its data. The rest of the app goes through this
 * interface and names each piece of data by a key:
 *
 *   projects/<id>.json            uploads/<projectId>/<file>
 *   creators.json                 creators/<id>/voice.json, learning.json
 *   studio.json                   settings.json
 *
 * The local version stores each key as a file under the data folder, the
 * same layout the app used before this interface existed, so existing data
 * keeps working. A hosted version implements the same methods.
 */
export interface Storage {
  /** The parsed JSON stored at a key, or null when there is none. */
  readJson<T>(key: string): Promise<T | null>;
  writeJson(key: string, value: unknown): Promise<void>;
  /** Every readable JSON document directly inside a prefix such as "projects". Unreadable ones are skipped. */
  listJson<T>(prefix: string): Promise<T[]>;
  /** The bytes stored at a key, or null when there are none. */
  readBlob(key: string): Promise<Buffer | null>;
  writeBlob(key: string, bytes: Buffer, mimeType: string): Promise<void>;
  /** Removes one key. Does nothing when it is not there. */
  remove(key: string): Promise<void>;
  /** Removes every key under a prefix such as "uploads/<projectId>". */
  removeAll(prefix: string): Promise<void>;
  /** Removes a shoot's post kit (hosted only; there are none locally). */
  removeKit(projectId: string): Promise<void>;
  /**
   * Where the browser can send a file of any size straight to a key, so
   * large originals never pass through a server request (Vercel caps those
   * at 4.5 MB). The upload is a PUT of the raw bytes with these headers.
   */
  uploadTarget(key: string, mimeType: string): Promise<UploadTarget>;
  /** The size of what is stored at a key, or null when there is nothing. */
  blobSize(key: string): Promise<number | null>;
  /**
   * A short-lived link the browser can download a key from, for files too
   * large to send back through a server response. Null when the server
   * should send the bytes itself (locally).
   */
  blobLink(key: string, seconds: number, downloadName?: string): Promise<string | null>;
}

export interface UploadTarget {
  url: string;
  headers: Record<string, string>;
}

const KEY = /^[A-Za-z0-9._-]+(\/[A-Za-z0-9._-]+)*$/;

/** Keys are built from validated ids, but refuse anything that could leave the data area. */
export function assertKey(key: string): string {
  if (!KEY.test(key) || key.split("/").some((part) => part === "." || part === "..")) {
    throw new Error(`Invalid storage key: ${key}`);
  }
  return key;
}

export function dataDir(): string {
  return path.resolve(/* turbopackIgnore: true */ process.env.CC_DATA_DIR ?? "data");
}

/** Writes to a temporary file and renames it, so a crash never leaves half a file. */
export async function writeJsonAtomic(file: string, value: unknown): Promise<void> {
  await fs.mkdir(path.dirname(file), { recursive: true });
  const temp = `${file}.${randomUUID()}.tmp`;
  await fs.writeFile(temp, JSON.stringify(value, null, 2), "utf8");
  await fs.rename(temp, file);
}

const missing = (error: unknown) => (error as NodeJS.ErrnoException).code === "ENOENT";

/** Files under the data folder. The folder is read on every call, so tests can point it elsewhere. */
export class LocalStorage implements Storage {
  private file(key: string): string {
    return path.join(dataDir(), assertKey(key));
  }

  async readJson<T>(key: string): Promise<T | null> {
    try {
      return JSON.parse(await fs.readFile(this.file(key), "utf8")) as T;
    } catch (error) {
      if (missing(error)) return null;
      throw error;
    }
  }

  writeJson(key: string, value: unknown): Promise<void> {
    return writeJsonAtomic(this.file(key), value);
  }

  async listJson<T>(prefix: string): Promise<T[]> {
    const dir = this.file(prefix);
    let names: string[];
    try {
      names = await fs.readdir(dir);
    } catch {
      return [];
    }
    const found: T[] = [];
    for (const name of names) {
      if (!name.endsWith(".json")) continue;
      try {
        found.push(JSON.parse(await fs.readFile(path.join(dir, name), "utf8")) as T);
      } catch {
        // Skip unreadable files so one bad file cannot hide the others.
      }
    }
    return found;
  }

  async readBlob(key: string): Promise<Buffer | null> {
    try {
      return await fs.readFile(this.file(key));
    } catch (error) {
      if (missing(error)) return null;
      throw error;
    }
  }

  async writeBlob(key: string, bytes: Buffer): Promise<void> {
    const file = this.file(key);
    await fs.mkdir(path.dirname(file), { recursive: true });
    await fs.writeFile(file, bytes);
  }

  async remove(key: string): Promise<void> {
    await fs.rm(this.file(key), { force: true });
  }

  async removeAll(prefix: string): Promise<void> {
    await fs.rm(this.file(prefix), { recursive: true, force: true });
  }

  /** Kits are hosted only: a phone cannot reach this computer's private server. */
  async removeKit(): Promise<void> {}

  /** Locally the app's own server takes the upload, through a link signed for this key only. */
  async uploadTarget(key: string, mimeType: string): Promise<UploadTarget> {
    const { localUploadUrl } = await import("./uploads");
    return { url: localUploadUrl(assertKey(key), mimeType), headers: { "Content-Type": mimeType } };
  }

  async blobSize(key: string): Promise<number | null> {
    try {
      const stat = await fs.stat(this.file(key));
      return stat.isFile() ? stat.size : null;
    } catch (error) {
      if (missing(error)) return null;
      throw error;
    }
  }

  async blobLink(): Promise<string | null> {
    return null;
  }
}

const local = new LocalStorage();

/**
 * Hosted installations (CC_STORAGE=supabase) keep each user's data apart, so
 * there is no shared storage to fall back on: every request must say whose
 * data it works with by running inside runWithStorage(). Sign-in (B3) does
 * that for each request; until then hosted storage refuses everything.
 */
export function isHosted(): boolean {
  return process.env.CC_STORAGE === "supabase";
}

const requestStorage = new AsyncLocalStorage<Storage>();

/** Runs work with the storage of one signed-in user. */
export function runWithStorage<T>(storage: Storage, work: () => Promise<T>): Promise<T> {
  return requestStorage.run(storage, work);
}

/** The storage for the current request: the signed-in user's when hosted, the data folder locally. */
export function getStorage(): Storage {
  const scoped = requestStorage.getStore();
  if (scoped) return scoped;
  if (isHosted()) throw new AppError(401, "SIGN_IN_REQUIRED", "Please sign in to continue.");
  return local;
}
