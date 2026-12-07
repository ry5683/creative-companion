import { createCipheriv, createDecipheriv, createHash, randomBytes } from "node:crypto";
import { AppError } from "../errors";
import { LocalStorage, isHosted } from "../storage";

/**
 * Sign-ins to other apps (the tokens Instagram, LinkedIn and the rest give
 * back) are sealed before they are stored: AES-256-GCM with a key only the
 * server has (CC_SOCIAL_KEY). The database and storage only ever hold the
 * sealed text, so a leaked table can't be used to post as anyone.
 *
 * Locally, when no key is set, a random one is made once and kept in the
 * data folder, beside the data it protects.
 */

const PREFIX = "v1.";

async function key(): Promise<Buffer> {
  const set = process.env.CC_SOCIAL_KEY?.trim();
  // Any long random string works: it is hashed into a 32-byte key.
  if (set) return createHash("sha256").update(set, "utf8").digest();
  if (isHosted()) {
    console.error("[social] CC_SOCIAL_KEY is not set, so accounts can't be connected (docs/publishing.md).");
    throw new AppError(503, "SOCIAL_SETUP", "Connecting accounts isn't switched on yet. Please try again later.");
  }
  const storage = new LocalStorage();
  const saved = await storage.readBlob("social/key");
  if (saved?.length === 32) return saved;
  const made = randomBytes(32);
  await storage.writeBlob("social/key", made);
  return made;
}

/** Seals a value (usually the JSON of a sign-in) so only this server can read it. */
export async function seal(value: unknown): Promise<string> {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", await key(), iv);
  const body = Buffer.concat([cipher.update(JSON.stringify(value), "utf8"), cipher.final()]);
  return PREFIX + Buffer.concat([iv, cipher.getAuthTag(), body]).toString("base64url");
}

/** Opens a sealed value. Throws if it was changed or sealed with another key. */
export async function unseal<T>(sealed: string): Promise<T> {
  if (!sealed.startsWith(PREFIX)) throw new Error("Not a sealed value.");
  const raw = Buffer.from(sealed.slice(PREFIX.length), "base64url");
  const decipher = createDecipheriv("aes-256-gcm", await key(), raw.subarray(0, 12));
  decipher.setAuthTag(raw.subarray(12, 28));
  const text = Buffer.concat([decipher.update(raw.subarray(28)), decipher.final()]).toString("utf8");
  return JSON.parse(text) as T;
}
