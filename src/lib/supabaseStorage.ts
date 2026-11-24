import { randomUUID } from "node:crypto";
import type { SupabaseClient } from "@supabase/supabase-js";
import { AppError } from "./errors";
import { assertKey, type Storage } from "./storage";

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
    private readonly userId: string,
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
