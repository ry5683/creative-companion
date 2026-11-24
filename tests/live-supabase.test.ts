import { randomBytes, randomUUID } from "node:crypto";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { SupabaseStorage, PHOTO_BUCKET } from "@/lib/supabaseStorage";

/**
 * Isolation checks against the real Supabase project. Skipped unless
 * CC_LIVE_SUPABASE=1, with the project's URL and keys in the environment:
 *
 *   set -a; . ./.env.local; set +a; CC_LIVE_SUPABASE=1 npx vitest run tests/live-supabase.test.ts
 *
 * It creates two throwaway accounts (confirmed directly, so no email is
 * sent), checks that neither can reach the other's documents or photos and
 * that a signed-out caller reaches nothing, then deletes the accounts and
 * everything they stored.
 */

const live = process.env.CC_LIVE_SUPABASE === "1";
const URL = process.env.NEXT_PUBLIC_SUPABASE_URL ?? "";
const PUBLISHABLE = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ?? "";
const SECRET = process.env.SUPABASE_SECRET_KEY ?? "";

const noSession = { auth: { persistSession: false, autoRefreshToken: false } };
const JPEG = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0xff, 0xd9]);

type User = { id: string; db: SupabaseClient; storage: SupabaseStorage };

describe.skipIf(!live)("live Supabase isolation", () => {
  // Created only when the suite runs: without the env vars there is no URL.
  let admin: SupabaseClient;
  const created: string[] = [];
  let a: User;
  let b: User;
  const project = randomUUID();

  async function makeUser(label: string): Promise<User> {
    const email = `cc-isolation-${label}-${randomUUID().slice(0, 8)}@example.com`;
    const password = randomBytes(24).toString("base64url");
    const { data, error } = await admin.auth.admin.createUser({ email, password, email_confirm: true });
    if (error || !data.user) throw new Error(`Could not create test user: ${error?.message}`);
    created.push(data.user.id);
    const db = createClient(URL, PUBLISHABLE, noSession);
    const signIn = await db.auth.signInWithPassword({ email, password });
    if (signIn.error) throw new Error(`Could not sign in test user: ${signIn.error.message}`);
    return { id: data.user.id, db, storage: new SupabaseStorage(db, data.user.id) };
  }

  beforeAll(async () => {
    admin = createClient(URL, SECRET, noSession);
    a = await makeUser("a");
    b = await makeUser("b");
    await a.storage.writeJson(`projects/${project}.json`, { id: project, name: "A's wedding" });
    await a.storage.writeBlob(`uploads/${project}/a.jpg`, JPEG, "image/jpeg");
  }, 60_000);

  afterAll(async () => {
    // Photos are not removed by the account cascade, so remove them first.
    for (const id of created) {
      const { data } = await admin.storage.from(PHOTO_BUCKET).list(`${id}/uploads/${project}`);
      const paths = (data ?? []).map((o) => `${id}/uploads/${project}/${o.name}`);
      if (paths.length) await admin.storage.from(PHOTO_BUCKET).remove(paths);
      // Their documents go with the account (on delete cascade). The secret
      // key has no grant on the documents table, so confirm that with
      // `select count(*) from documents` in the SQL editor if needed.
      await admin.auth.admin.deleteUser(id);
    }
  }, 60_000);

  it("lets a user read back their own document and photo through the app's storage", async () => {
    expect(await a.storage.readJson(`projects/${project}.json`)).toEqual({ id: project, name: "A's wedding" });
    expect((await a.storage.listJson("projects")).length).toBe(1);
    expect((await a.storage.readBlob(`uploads/${project}/a.jpg`))?.equals(JPEG)).toBe(true);
  });

  it("shows another user none of it, even when they name the owner", async () => {
    expect(await b.storage.listJson("projects")).toEqual([]);
    const direct = await b.db.from("documents").select("*").eq("user_id", a.id);
    expect(direct.error).toBeNull();
    expect(direct.data).toEqual([]);
    const photo = await b.db.storage.from(PHOTO_BUCKET).download(`${a.id}/uploads/${project}/a.jpg`);
    expect(photo.data).toBeNull();
  });

  it("does not let another user change, delete or plant data in someone's account", async () => {
    const changed = await b.db.from("documents").update({ value: { name: "changed" } }).eq("user_id", a.id).select();
    expect(changed.data ?? []).toEqual([]);
    const deleted = await b.db.from("documents").delete().eq("user_id", a.id).select();
    expect(deleted.data ?? []).toEqual([]);
    const planted = await b.db.from("documents").insert({ user_id: a.id, key: "projects/x.json", value: {} });
    expect(planted.error).not.toBeNull();

    const upload = await b.db.storage.from(PHOTO_BUCKET).upload(`${a.id}/uploads/${project}/b.jpg`, JPEG, { contentType: "image/jpeg" });
    expect(upload.error).not.toBeNull();
    await b.db.storage.from(PHOTO_BUCKET).remove([`${a.id}/uploads/${project}/a.jpg`]);

    expect(await a.storage.readJson(`projects/${project}.json`)).toEqual({ id: project, name: "A's wedding" });
    expect((await a.storage.readBlob(`uploads/${project}/a.jpg`))?.equals(JPEG)).toBe(true);
  });

  it("gives a signed-out caller nothing, and photos have no public address", async () => {
    const anon = createClient(URL, PUBLISHABLE, noSession);
    const docs = await anon.from("documents").select("*");
    expect(docs.data ?? []).toEqual([]);
    const photo = await anon.storage.from(PHOTO_BUCKET).download(`${a.id}/uploads/${project}/a.jpg`);
    expect(photo.data).toBeNull();
    const publicUrl = anon.storage.from(PHOTO_BUCKET).getPublicUrl(`${a.id}/uploads/${project}/a.jpg`).data.publicUrl;
    expect((await fetch(publicUrl)).ok).toBe(false);
  });

  it("refuses files that are not images, or over 5 MB, even for the owner", async () => {
    const text = await a.db.storage.from(PHOTO_BUCKET).upload(`${a.id}/uploads/${project}/x.txt`, Buffer.from("hi"), { contentType: "text/plain" });
    expect(text.error).not.toBeNull();
    const big = await a.db.storage
      .from(PHOTO_BUCKET)
      .upload(`${a.id}/uploads/${project}/big.jpg`, Buffer.alloc(5 * 1024 * 1024 + 1), { contentType: "image/jpeg" });
    expect(big.error).not.toBeNull();
  }, 60_000);

  it("lets only one of many simultaneous AI calls through, per user", async () => {
    const attempts = await Promise.all(Array.from({ length: 6 }, () => a.db.rpc("start_ai_call", { p_kind: "narrative" })));
    const started = attempts.filter((r) => !r.error);
    expect(started).toHaveLength(1);
    expect(attempts.filter((r) => r.error?.message.includes("cc_busy"))).toHaveLength(5);
    // Another user is not blocked by it.
    const other = await b.db.rpc("start_ai_call", { p_kind: "revise" });
    expect(other.error).toBeNull();
    await b.db.rpc("finish_ai_call", { p_id: other.data, p_outcome: "ok" });
    // Finishing frees the user for their next call.
    await a.db.rpc("finish_ai_call", { p_id: started[0].data, p_outcome: "ok", p_input_tokens: 10, p_output_tokens: 5 });
    const next = await a.db.rpc("start_ai_call", { p_kind: "narrative" });
    expect(next.error).toBeNull();
    await a.db.rpc("finish_ai_call", { p_id: next.data, p_outcome: "failed" });
  });

  it("shows each user only their own AI calls, and lets nobody write, refund or read the limits", async () => {
    const mine = await a.db.from("ai_calls").select("kind, outcome");
    expect(mine.data).toEqual(expect.arrayContaining([{ kind: "narrative", outcome: "ok" }, { kind: "narrative", outcome: "failed" }]));
    expect((await b.db.from("ai_calls").select("user_id")).data?.every((r) => r.user_id === b.id)).toBe(true);
    expect((await a.db.from("ai_calls").insert({ user_id: a.id, kind: "x" })).error).not.toBeNull();
    const del = await a.db.from("ai_calls").delete().eq("user_id", a.id).select();
    expect(del.error !== null || (del.data ?? []).length === 0).toBe(true);
    const upd = await a.db.from("ai_calls").update({ started_at: "2000-01-01T00:00:00Z" }).eq("user_id", a.id).select();
    expect(upd.error !== null || (upd.data ?? []).length === 0).toBe(true);
    expect((await a.db.from("ai_limits").select("*")).data ?? []).toEqual([]);
    const anon = createClient(URL, PUBLISHABLE, noSession);
    expect((await anon.rpc("start_ai_call", { p_kind: "narrative" })).error).not.toBeNull();
    expect((await anon.from("ai_calls").select("*")).data ?? []).toEqual([]);
  });

  it("deletes a project's photos completely", async () => {
    await a.storage.writeBlob(`uploads/${project}/c.jpg`, JPEG, "image/jpeg");
    await a.storage.removeAll(`uploads/${project}`);
    expect(await a.storage.readBlob(`uploads/${project}/a.jpg`)).toBeNull();
    const { data } = await admin.storage.from(PHOTO_BUCKET).list(`${a.id}/uploads/${project}`);
    expect(data ?? []).toEqual([]);
  });
});
