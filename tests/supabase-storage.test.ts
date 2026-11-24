import type { SupabaseClient } from "@supabase/supabase-js";
import { afterEach, describe, expect, it } from "vitest";
import { getStorage, runWithStorage, type Storage } from "@/lib/storage";
import { SupabaseStorage } from "@/lib/supabaseStorage";
import { AppError } from "@/lib/errors";
import { createProject, listProjects } from "@/lib/store";

/**
 * SupabaseStorage against an in-memory stand-in for the parts of the
 * Supabase client it uses. The stand-in applies filters literally (it has
 * no row-level security), so these tests show that the class itself scopes
 * every call to its user; tests/supabase-rls.test.ts covers the database.
 */

type Row = { user_id: string; key: string; value: unknown };

function likeToRegExp(pattern: string): RegExp {
  let out = "";
  for (let i = 0; i < pattern.length; i++) {
    const c = pattern[i];
    if (c === "\\") out += pattern[++i].replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    else if (c === "%") out += ".*";
    else if (c === "_") out += ".";
    else out += c.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  }
  return new RegExp(`^${out}$`);
}

function fakeSupabase() {
  const rows: Row[] = [];
  const objects = new Map<string, Buffer>();
  const calls: string[] = [];
  const nonces: (string | undefined)[] = [];

  function query() {
    const filters: ((r: Row) => boolean)[] = [];
    let mode: "select" | "delete" = "select";
    let range: [number, number] | null = null;
    const run = () => {
      const matched = rows.filter((r) => filters.every((f) => f(r))).sort((a, b) => a.key.localeCompare(b.key));
      if (mode === "delete") {
        for (const r of matched) rows.splice(rows.indexOf(r), 1);
        return { data: null, error: null };
      }
      return { data: range ? matched.slice(range[0], range[1] + 1) : matched, error: null };
    };
    const builder = {
      select: () => builder,
      delete: () => ((mode = "delete"), builder),
      eq: (col: keyof Row, v: unknown) => (filters.push((r) => r[col] === v), builder),
      like: (col: "key", p: string) => (filters.push((r) => likeToRegExp(p).test(r[col])), builder),
      order: () => builder,
      range: (a: number, b: number) => ((range = [a, b]), builder),
      maybeSingle: async () => {
        const { data } = run();
        return { data: (data as Row[])[0] ?? null, error: null };
      },
      upsert: async (row: Row) => {
        calls.push(`upsert ${row.user_id} ${row.key}`);
        const at = rows.findIndex((r) => r.user_id === row.user_id && r.key === row.key);
        if (at >= 0) rows[at] = row;
        else rows.push(row);
        return { error: null };
      },
      then: (resolve: (v: unknown) => void) => resolve(run()),
    };
    return builder;
  }

  const bucket = {
    download: async (p: string, options?: { cacheNonce?: string }) => {
      calls.push(`download ${p}`);
      nonces.push(options?.cacheNonce);
      const b = objects.get(p);
      return b
        ? { data: new Blob([new Uint8Array(b)]), error: null }
        : { data: null, error: { message: "Object not found", statusCode: "404" } };
    },
    upload: async (p: string, bytes: Buffer) => {
      calls.push(`upload ${p}`);
      objects.set(p, bytes);
      return { error: null };
    },
    remove: async (paths: string[]) => {
      calls.push(`remove ${paths.join(",")}`);
      for (const p of paths) objects.delete(p);
      return { data: [], error: null };
    },
    list: async (folder: string) => {
      const names = new Set<string>();
      const items: { name: string; id: string | null }[] = [];
      for (const p of objects.keys()) {
        if (!p.startsWith(`${folder}/`)) continue;
        const [first, ...rest] = p.slice(folder.length + 1).split("/");
        if (names.has(first)) continue;
        names.add(first);
        items.push({ name: first, id: rest.length ? null : "file" });
      }
      return { data: items, error: null };
    },
  };

  const client = { from: () => query(), storage: { from: () => bucket } } as unknown as SupabaseClient;
  return { client, rows, objects, calls, nonces };
}

const ALICE = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const BOB = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";

describe("Supabase storage", () => {
  it("keeps each user's documents and photos under their own id", async () => {
    const fake = fakeSupabase();
    const alice: Storage = new SupabaseStorage(fake.client, ALICE);
    const bob: Storage = new SupabaseStorage(fake.client, BOB);

    await alice.writeJson("projects/p1.json", { id: "p1" });
    await alice.writeBlob("uploads/p1/a.jpg", Buffer.from("jpeg"), "image/jpeg");

    expect(await alice.readJson("projects/p1.json")).toEqual({ id: "p1" });
    expect(await bob.readJson("projects/p1.json")).toBeNull();
    expect(await bob.listJson("projects")).toEqual([]);
    expect((await alice.readBlob("uploads/p1/a.jpg"))?.toString()).toBe("jpeg");
    expect(await bob.readBlob("uploads/p1/a.jpg")).toBeNull();
    expect([...fake.objects.keys()]).toEqual([`${ALICE}/uploads/p1/a.jpg`]);

    await bob.remove("projects/p1.json");
    await bob.removeAll("uploads/p1");
    expect(await alice.readJson("projects/p1.json")).toEqual({ id: "p1" });
    expect(fake.objects.size).toBe(1);
  });

  it("lists only documents directly inside a prefix, treating _ in keys literally", async () => {
    const fake = fakeSupabase();
    const s = new SupabaseStorage(fake.client, ALICE);
    await s.writeJson("projects/a.json", { id: "a" });
    await s.writeJson("projects/b.json", { id: "b" });
    await s.writeJson("projects/sub/c.json", { id: "c" });
    await s.writeJson("projectsXa.json", { id: "x" });
    await s.writeJson("creators/s_1/voice.json", { id: "v1" });
    await s.writeJson("creators/sx1/voice.json", { id: "v2" });
    expect((await s.listJson<{ id: string }>("projects")).map((p) => p.id)).toEqual(["a", "b"]);

    await s.removeAll("creators/s_1");
    expect(await s.readJson("creators/sx1/voice.json")).toEqual({ id: "v2" });
    expect(await s.readJson("creators/s_1/voice.json")).toBeNull();
  });

  it("reads every photo past the CDN cache, so a deleted photo is not served from it", async () => {
    const fake = fakeSupabase();
    const s = new SupabaseStorage(fake.client, ALICE);
    await s.writeBlob("uploads/p1/a.jpg", Buffer.from("1"), "image/jpeg");
    await s.readBlob("uploads/p1/a.jpg");
    await s.readBlob("uploads/p1/a.jpg");
    expect(fake.nonces).toHaveLength(2);
    expect(fake.nonces.every((n) => typeof n === "string" && n.length > 0)).toBe(true);
    expect(new Set(fake.nonces).size).toBe(2);
  });

  it("removes a project's photos, including any in subfolders", async () => {
    const fake = fakeSupabase();
    const s = new SupabaseStorage(fake.client, ALICE);
    await s.writeBlob("uploads/p1/a.jpg", Buffer.from("1"), "image/jpeg");
    await s.writeBlob("uploads/p1/thumbs/a.jpg", Buffer.from("2"), "image/jpeg");
    await s.writeBlob("uploads/p2/b.jpg", Buffer.from("3"), "image/jpeg");
    await s.removeAll("uploads/p1");
    expect([...fake.objects.keys()]).toEqual([`${ALICE}/uploads/p2/b.jpg`]);
  });

  it("refuses unsafe keys and a missing user id before calling Supabase", async () => {
    const fake = fakeSupabase();
    const s = new SupabaseStorage(fake.client, ALICE);
    await expect(s.readJson("../x.json")).rejects.toThrow(/Invalid storage key/);
    await expect(s.writeBlob("uploads/../../b/x.jpg", Buffer.from(""), "image/jpeg")).rejects.toThrow(/Invalid storage key/);
    expect(fake.calls).toEqual([]);
    expect(() => new SupabaseStorage(fake.client, "")).toThrow();
    expect(() => new SupabaseStorage(fake.client, "studio")).toThrow();
  });
});

describe("hosted mode", () => {
  afterEach(() => {
    delete process.env.CC_STORAGE;
  });

  it("refuses to touch any data outside a signed-in request", async () => {
    process.env.CC_STORAGE = "supabase";
    expect(() => getStorage()).toThrow(AppError);
    await expect(listProjects()).rejects.toMatchObject({ status: 401, code: "SIGN_IN_REQUIRED" });
    await expect(createProject("Leak")).rejects.toMatchObject({ status: 401 });
  });

  it("uses the request's own storage inside runWithStorage, and keeps concurrent requests apart", async () => {
    process.env.CC_STORAGE = "supabase";
    const fake = fakeSupabase();
    const alice = new SupabaseStorage(fake.client, ALICE);
    const bob = new SupabaseStorage(fake.client, BOB);
    await Promise.all([
      runWithStorage(alice, () => createProject("Alice and Sam")),
      runWithStorage(bob, () => createProject("Bob and Lee")),
    ]);
    const [a, b] = await Promise.all([
      runWithStorage(alice, () => listProjects()),
      runWithStorage(bob, () => listProjects()),
    ]);
    expect(a.map((p) => p.name)).toEqual(["Alice and Sam"]);
    expect(b.map((p) => p.name)).toEqual(["Bob and Lee"]);
    expect(fake.rows.map((r) => r.user_id).sort()).toEqual([ALICE, BOB]);
  });
});
