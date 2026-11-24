import { readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

/**
 * Runs the real migration in an in-memory Postgres and checks, as each kind
 * of caller, that nobody can reach another user's documents or photos.
 *
 * Supabase's own auth and storage schemas are not available here, so a
 * minimal stand-in provides what the migration relies on: the anon and
 * authenticated roles, auth.users, auth.uid() (read from the request's JWT
 * claims, as Supabase does), storage.buckets, storage.objects and
 * storage.foldername(). This proves the policies; the same checks must
 * still be repeated once against the real project (docs/release-progress.md).
 */

const SUPABASE_STAND_IN = `
  create role anon nologin;
  create role authenticated nologin;
  create role service_role nologin bypassrls;
  grant usage on schema public to anon, authenticated, service_role;

  create schema auth;
  create table auth.users (id uuid primary key);
  create function auth.uid() returns uuid language sql stable as $$
    select nullif(current_setting('request.jwt.claims', true)::jsonb ->> 'sub', '')::uuid
  $$;
  grant usage on schema auth to anon, authenticated, service_role;

  create schema storage;
  create table storage.buckets (
    id text primary key, name text not null, public boolean default false,
    file_size_limit bigint, allowed_mime_types text[]
  );
  create table storage.objects (
    id uuid primary key default gen_random_uuid(),
    bucket_id text references storage.buckets (id),
    name text not null,
    unique (bucket_id, name)
  );
  alter table storage.objects enable row level security;
  create function storage.foldername(name text) returns text[] language sql immutable as $$
    select (string_to_array(name, '/'))[1 : array_length(string_to_array(name, '/'), 1) - 1]
  $$;
  grant usage on schema storage to anon, authenticated, service_role;
  grant select, insert, update, delete on storage.objects to anon, authenticated, service_role;
  grant select on storage.buckets to anon, authenticated, service_role;
  grant all on all tables in schema public to service_role;
`;

const ALICE = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const BOB = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";

let db: PGlite;

type Caller = { role: "anon" } | { role: "authenticated"; user: string };

/** Runs SQL as an API caller would reach the database, in its own transaction. */
async function as<T = Record<string, unknown>>(caller: Caller, sql: string, params: unknown[] = []) {
  return db.transaction(async (tx) => {
    const claims = caller.role === "authenticated" ? { sub: caller.user, role: "authenticated" } : { role: "anon" };
    await tx.query(`select set_config('request.jwt.claims', $1, true)`, [JSON.stringify(claims)]);
    await tx.exec(`set local role ${caller.role}`);
    return tx.query<T>(sql, params);
  });
}

const alice: Caller = { role: "authenticated", user: ALICE };
const bob: Caller = { role: "authenticated", user: BOB };
const anon: Caller = { role: "anon" };

beforeAll(async () => {
  db = new PGlite();
  await db.exec(SUPABASE_STAND_IN);
  const dir = path.resolve(import.meta.dirname, "../supabase/migrations");
  for (const file of readdirSync(dir).filter((f) => f.endsWith(".sql")).sort()) {
    await db.exec(readFileSync(path.join(dir, file), "utf8"));
  }
  await db.exec(`grant all on all tables in schema public to service_role`);
  await db.query(`insert into auth.users (id) values ($1), ($2)`, [ALICE, BOB]);
}, 30_000);

afterAll(async () => {
  await db?.close();
});

beforeEach(async () => {
  await db.exec(`delete from public.documents; delete from storage.objects;`);
  await as(alice, `insert into public.documents (user_id, key, value) values ($1, 'projects/p1.json', '{"name":"Alice wedding"}')`, [ALICE]);
  await as(alice, `insert into storage.objects (bucket_id, name) values ('photos', $1)`, [`${ALICE}/uploads/p1/a.jpg`]);
});

describe("documents table", () => {
  it("lets a user read and change their own documents", async () => {
    const mine = await as(alice, `select key from public.documents`);
    expect(mine.rows).toEqual([{ key: "projects/p1.json" }]);
    const changed = await as(alice, `update public.documents set value = '{"name":"x"}' where key = 'projects/p1.json'`);
    expect(changed.affectedRows).toBe(1);
  });

  it("shows another user nothing, even when they ask for the row by id", async () => {
    const all = await as(bob, `select * from public.documents`);
    expect(all.rows).toEqual([]);
    const direct = await as(bob, `select * from public.documents where user_id = $1`, [ALICE]);
    expect(direct.rows).toEqual([]);
  });

  it("does not let another user change or delete them", async () => {
    const updated = await as(bob, `update public.documents set value = '{"name":"hacked"}' where user_id = $1`, [ALICE]);
    expect(updated.affectedRows).toBe(0);
    const deleted = await as(bob, `delete from public.documents where user_id = $1`, [ALICE]);
    expect(deleted.affectedRows).toBe(0);
    const still = await as(alice, `select value->>'name' as name from public.documents`);
    expect(still.rows).toEqual([{ name: "Alice wedding" }]);
  });

  it("refuses a document written under someone else's id, or moved to it", async () => {
    await expect(
      as(bob, `insert into public.documents (user_id, key, value) values ($1, 'projects/p2.json', '{}')`, [ALICE]),
    ).rejects.toThrow(/row-level security/);
    await expect(as(alice, `update public.documents set user_id = $1`, [BOB])).rejects.toThrow(/row-level security/);
  });

  it("gives a signed-out caller no access at all", async () => {
    await expect(as(anon, `select * from public.documents`)).rejects.toThrow(/permission denied/);
    await expect(
      as(anon, `insert into public.documents (user_id, key, value) values ($1, 'x.json', '{}')`, [ALICE]),
    ).rejects.toThrow(/permission denied/);
  });

  it("refuses keys that could escape the data layout, and oversized documents", async () => {
    for (const key of ["../x.json", "projects/../x.json", "/abs.json", "a//b.json", "a b.json", "./x"]) {
      await expect(
        as(alice, `insert into public.documents (user_id, key, value) values ($1, $2, '{}')`, [ALICE, key]),
      ).rejects.toThrow(/documents_key_format/);
    }
    await expect(
      as(alice, `insert into public.documents (user_id, key, value) values ($1, 'big.json', jsonb_build_object('x', repeat(md5(random()::text), 70000)))`, [ALICE]),
    ).rejects.toThrow(/documents_value_size/);
  });

  it("deletes a user's documents when their account is deleted", async () => {
    await db.query(`delete from auth.users where id = $1`, [ALICE]);
    const left = await db.query(`select count(*)::int as n from public.documents`);
    expect(left.rows).toEqual([{ n: 0 }]);
    await db.query(`insert into auth.users (id) values ($1)`, [ALICE]);
  });
});

describe("photos bucket", () => {
  it("is private and limited to images of 5 MB", async () => {
    const bucket = await db.query(`select public, file_size_limit, allowed_mime_types from storage.buckets where id = 'photos'`);
    expect(bucket.rows).toEqual([
      { public: false, file_size_limit: 5242880, allowed_mime_types: ["image/jpeg", "image/png", "image/webp"] },
    ]);
  });

  it("lets a user see only the photos in their own folder", async () => {
    expect((await as(alice, `select name from storage.objects`)).rows).toEqual([{ name: `${ALICE}/uploads/p1/a.jpg` }]);
    expect((await as(bob, `select name from storage.objects`)).rows).toEqual([]);
    expect((await as(anon, `select name from storage.objects`)).rows).toEqual([]);
  });

  it("does not let another user add to, rename into, or delete from someone's folder", async () => {
    await expect(
      as(bob, `insert into storage.objects (bucket_id, name) values ('photos', $1)`, [`${ALICE}/uploads/p1/b.jpg`]),
    ).rejects.toThrow(/row-level security/);
    await expect(
      as(anon, `insert into storage.objects (bucket_id, name) values ('photos', $1)`, [`${ALICE}/uploads/p1/c.jpg`]),
    ).rejects.toThrow(/row-level security/);
    expect((await as(bob, `delete from storage.objects`)).affectedRows).toBe(0);
    expect((await as(bob, `update storage.objects set name = $1`, [`${BOB}/stolen.jpg`])).affectedRows).toBe(0);
    await expect(
      as(alice, `update storage.objects set name = $1`, [`${BOB}/uploads/p1/a.jpg`]),
    ).rejects.toThrow(/row-level security/);
  });

  it("does not let a photo be filed at the top level or in another bucket", async () => {
    await expect(as(alice, `insert into storage.objects (bucket_id, name) values ('photos', 'loose.jpg')`)).rejects.toThrow(
      /row-level security/,
    );
    await db.exec(`insert into storage.buckets (id, name) values ('other', 'other') on conflict do nothing`);
    await expect(
      as(alice, `insert into storage.objects (bucket_id, name) values ('other', $1)`, [`${ALICE}/x.jpg`]),
    ).rejects.toThrow(/row-level security/);
  });
});
