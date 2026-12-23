import { randomUUID } from "node:crypto";
import type { SupabaseClient } from "@supabase/supabase-js";
import { AppError } from "./errors";
import { assertKey, type Storage, type UploadTarget } from "./storage";

/**
 * One signed-in user's data in Supabase (see
 * supabase/migrations/*_hosted_storage.sql):
 *
 *   JSON documents  ->  public.documents, one row per (user_id, key)
 *   uploads/...     ->  the private "photos" bucket, at <user id>/uploads/...
 *
 * The client must carry that user's own access token, never the secret key,
 * so row-level security keeps users apart even if this code had a bug. Every
 * query also names the user explicitly, so a token for someone else finds
 * nothing rather than their data.
 */

export const PHOTO_BUCKET = "photos";
/** Post kits, one JSON file per shoot (see supabase/migrations/*_post_kits.sql). */
export const KIT_BUCKET = "kits";
/** True for a link this app made to a photo in its own storage, the only kind it shows or sends on. */
export function isPhotoLink(url: string): boolean {
  const origin = (process.env.NEXT_PUBLIC_SUPABASE_URL ?? "").replace(/\/$/, "");
  if (!origin || !URL.canParse(url)) return false;
  // Compared after "../" is worked out, so a link can't start in the photos and end somewhere else.
  const { href, pathname } = new URL(url);
  return href.startsWith(`${origin}/storage/v1/object/sign/${PHOTO_BUCKET}/`) && !/%2f|%5c/i.test(pathname);
}

const TABLE = "documents";
const PAGE = 1000;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Photos are the only blobs; everything else is a JSON document. */
const isBlobKey = (key: string) => key === "uploads" || key.startsWith("uploads/");

/** LIKE treats "_" and "%" as wildcards, and keys may contain "_". */
const likePrefix = (prefix: string) => `${prefix.replace(/[\\%_]/g, (c) => `\\${c}`)}/%`;

/** The provider's message is logged on the server (never shown to the user); it holds no document contents. */
function failure(operation: string, error: { message?: string }): Error {
  return new Error(`Storage ${operation} failed: ${error.message ?? "unknown error"}`);
}

function isNotFound(error: { message?: string; status?: number; statusCode?: string }): boolean {
  return error.status === 404 || error.statusCode === "404" || /not[ _-]?found/i.test(error.message ?? "");
}

export class SupabaseStorage implements Storage {
  constructor(
    /** The signed-in user's own client; the usage ledger uses it too. */
    readonly db: SupabaseClient,
    readonly userId: string,
  ) {
    if (!UUID.test(userId)) throw new Error("SupabaseStorage needs the signed-in user's id.");
  }

  private objectPath(key: string): string {
    return `${this.userId}/${assertKey(key)}`;
  }

  async readJson<T>(key: string): Promise<T | null> {
    const { data, error } = await this.db
      .from(TABLE)
      .select("value")
      .eq("user_id", this.userId)
      .eq("key", assertKey(key))
      .maybeSingle();
    if (error) throw failure("read", error);
    return data ? (data.value as T) : null;
  }

  async writeJson(key: string, value: unknown): Promise<void> {
    const { error } = await this.db
      .from(TABLE)
      .upsert({ user_id: this.userId, key: assertKey(key), value }, { onConflict: "user_id,key" });
    if (error?.message.includes("documents_value_size")) {
      throw new AppError(413, "TOO_LARGE", "This is too large to save. Shorten some notes or transcripts, then try again.");
    }
    if (error) throw failure("write", error);
  }

  async listJson<T>(prefix: string): Promise<T[]> {
    const base = `${assertKey(prefix)}/`;
    const found: T[] = [];
    for (let from = 0; ; from += PAGE) {
      const { data, error } = await this.db
        .from(TABLE)
        .select("key, value")
        .eq("user_id", this.userId)
        .like("key", likePrefix(assertKey(prefix)))
        .order("key")
        .range(from, from + PAGE - 1);
      if (error) throw failure("list", error);
      const rows = (data ?? []) as { key: string; value: unknown }[];
      for (const row of rows) {
        // Directly inside the prefix only, like the local folder listing.
        const rest = row.key.slice(base.length);
        if (!rest.includes("/") && rest.endsWith(".json")) found.push(row.value as T);
      }
      if (rows.length < PAGE) return found;
    }
  }

  async readBlob(key: string): Promise<Buffer | null> {
    // Supabase's CDN serves a cached copy of an object even after it is
    // deleted or replaced (verified against the live project). A fresh nonce
    // makes every read check storage, so a deleted photo is gone at once.
    const { data, error } = await this.db.storage
      .from(PHOTO_BUCKET)
      .download(this.objectPath(key), { cacheNonce: randomUUID() });
    if (error) {
      if (isNotFound(error)) return null;
      throw failure("download", error);
    }
    return Buffer.from(await data.arrayBuffer());
  }

  async writeBlob(key: string, bytes: Buffer, mimeType: string): Promise<void> {
    const { error } = await this.db.storage
      .from(PHOTO_BUCKET)
      .upload(this.objectPath(key), bytes, { contentType: mimeType, upsert: true });
    if (error) throw failure("upload", error);
  }

  /**
   * A signed upload link for one key in the user's own folder. Made with
   * the user's token, so the bucket's insert policy still decides; the
   * bucket's allowed types and the project's size limit apply to the upload.
   */
  async uploadTarget(key: string, mimeType: string): Promise<UploadTarget> {
    if (!isBlobKey(key)) throw new Error("Only uploads can be sent straight to storage.");
    const { data, error } = await this.db.storage
      .from(PHOTO_BUCKET)
      .createSignedUploadUrl(this.objectPath(key), { upsert: true });
    if (error || !data) throw failure("upload link", error ?? {});
    const apikey = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
    return {
      url: data.signedUrl,
      headers: {
        "Content-Type": mimeType,
        "x-upsert": "true",
        "cache-control": "max-age=3600",
        // The publishable key is public; the gateway asks for it on every call.
        ...(apikey ? { apikey } : {}),
      },
    };
  }

  async blobSize(key: string): Promise<number | null> {
    const full = this.objectPath(key);
    const slash = full.lastIndexOf("/");
    const folder = full.slice(0, slash);
    const name = full.slice(slash + 1);
    const { data, error } = await this.db.storage.from(PHOTO_BUCKET).list(folder, { limit: 100, search: name });
    if (error) {
      if (isNotFound(error)) return null;
      throw failure("list", error);
    }
    // search matches by prefix, so look for the exact name.
    const item = (data ?? []).find((f) => f.name === name && f.id !== null);
    if (!item) return null;
    const size = Number((item.metadata as { size?: unknown } | null)?.size);
    return Number.isFinite(size) ? size : 0;
  }

  async blobLink(key: string, seconds: number, downloadName?: string): Promise<string | null> {
    if (!isBlobKey(key)) throw new Error("Only uploads have links.");
    const { data, error } = await this.db.storage
      .from(PHOTO_BUCKET)
      .createSignedUrl(this.objectPath(key), seconds, downloadName ? { download: downloadName } : undefined);
    if (error || !data) {
      if (error && isNotFound(error)) return null;
      throw failure("link", error ?? {});
    }
    return data.signedUrl;
  }

  /**
   * A link to one stored photo that opens without signing in, until it
   * expires. Made with the user's own token, so it can only ever point at
   * their own photos.
   */
  async shareBlob(key: string, seconds: number): Promise<string> {
    if (!isBlobKey(key)) throw new Error("Only photos can be shared.");
    const { data, error } = await this.db.storage.from(PHOTO_BUCKET).createSignedUrl(this.objectPath(key), seconds);
    if (error || !data) throw failure("share", error ?? {});
    return data.signedUrl;
  }

  /**
   * Saves a shoot's post kit, replacing any earlier one, and returns where it
   * is and the token of a link to it that expires after `seconds`.
   */
  async saveKit(projectId: string, kit: unknown, seconds: number): Promise<{ path: string; token: string }> {
    const path = this.kitPath(projectId);
    const bytes = Buffer.from(JSON.stringify(kit));
    const upload = await this.db.storage
      .from(KIT_BUCKET)
      .upload(path, bytes, { contentType: "application/json", upsert: true });
    if (upload.error) throw failure("kit upload", upload.error);
    const { data, error } = await this.db.storage.from(KIT_BUCKET).createSignedUrl(path, seconds);
    if (error || !data) throw failure("kit link", error ?? {});
    const token = new URL(data.signedUrl).searchParams.get("token");
    if (!token) throw new Error("Storage kit link had no token.");
    return { path, token };
  }

  async removeKit(projectId: string): Promise<void> {
    const { error } = await this.db.storage.from(KIT_BUCKET).remove([this.kitPath(projectId)]);
    if (error && !isNotFound(error)) throw failure("kit delete", error);
  }

  private kitPath(projectId: string): string {
    if (!UUID.test(projectId)) throw new Error("A kit belongs to a project id.");
    return `${this.userId}/${projectId}.json`;
  }

  async remove(key: string): Promise<void> {
    if (isBlobKey(key)) {
      const { error } = await this.db.storage.from(PHOTO_BUCKET).remove([this.objectPath(key)]);
      if (error) throw failure("delete", error);
      return;
    }
    const { error } = await this.db.from(TABLE).delete().eq("user_id", this.userId).eq("key", assertKey(key));
    if (error) throw failure("delete", error);
  }

  async removeAll(prefix: string): Promise<void> {
    assertKey(prefix);
    if (isBlobKey(prefix)) {
      const paths = await this.listObjects(this.objectPath(prefix));
      for (let i = 0; i < paths.length; i += PAGE) {
        const { error } = await this.db.storage.from(PHOTO_BUCKET).remove(paths.slice(i, i + PAGE));
        if (error) throw failure("delete", error);
      }
      return;
    }
    const exact = await this.db.from(TABLE).delete().eq("user_id", this.userId).eq("key", prefix);
    if (exact.error) throw failure("delete", exact.error);
    const under = await this.db.from(TABLE).delete().eq("user_id", this.userId).like("key", likePrefix(prefix));
    if (under.error) throw failure("delete", under.error);
  }

  /** Every object path under a folder, including subfolders. */
  private async listObjects(folder: string): Promise<string[]> {
    const paths: string[] = [];
    for (let offset = 0; ; offset += PAGE) {
      const { data, error } = await this.db.storage.from(PHOTO_BUCKET).list(folder, { limit: PAGE, offset });
      if (error) throw failure("list", error);
      for (const item of data ?? []) {
        const full = `${folder}/${item.name}`;
        // Folders have no id; files do.
        if (item.id === null) paths.push(...(await this.listObjects(full)));
        else paths.push(full);
      }
      if ((data ?? []).length < PAGE) return paths;
    }
  }
}
