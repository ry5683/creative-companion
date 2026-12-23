import { createHash } from "node:crypto";
import { ORIGINAL_TYPES } from "../src/lib/uploads";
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
  create table auth.users (
    id uuid primary key, email text, created_at timestamptz not null default now(), last_sign_in_at timestamptz
  );
  create table auth.identities (
    id uuid primary key default gen_random_uuid(), user_id uuid references auth.users (id) on delete cascade, provider text not null
  );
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
  -- As a real Supabase project does: everything new starts out open to everyone, and a migration has to close it.
  alter default privileges in schema public grant all on tables to anon, authenticated, service_role;
  alter default privileges in schema public grant all on functions to anon, authenticated, service_role;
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
  await db.query(`insert into auth.users (id, email) values ($1, 'alice@example.com'), ($2, 'bob@example.com')`, [ALICE, BOB]);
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

describe("every table and function in the database", () => {
  /**
   * Nothing new can be added that anyone may read: these look at the whole
   * database, not a list someone has to remember to update.
   */
  it("has row-level security on every table, with every rule limited to the person's own rows", async () => {
    const open = await db.query(`select relname from pg_class where relnamespace = 'public'::regnamespace and relkind in ('r', 'p') and not relrowsecurity`);
    expect(open.rows).toEqual([]);
    // Word for word, so a rule that only asks "is anyone signed in?" or adds an "or ..." fails here.
    const own = [
      /^\(\( SELECT auth\.uid\(\) AS uid\) = user_id\)$/,
      /^\(user_id = \( SELECT auth\.uid\(\) AS uid\)\)$/,
      /^\(\(bucket_id = '(photos|kits)'::text\) AND \(\(storage\.foldername\(name\)\)\[1\] = \(\( SELECT auth\.uid\(\) AS uid\)\)::text\)\)$/,
    ];
    const rules = await db.query<{ policyname: string; roles: string; qual: string | null; with_check: string | null }>(
      `select policyname, roles::text, qual, with_check from pg_policies where schemaname in ('public', 'storage')`,
    );
    expect(rules.rows.length).toBeGreaterThan(10);
    for (const { policyname, roles, qual, with_check } of rules.rows) {
      expect(roles, policyname).toBe("{authenticated}");
      for (const rule of [qual, with_check]) if (rule !== null) expect(own.some((shape) => shape.test(rule)), `${policyname}: ${rule}`).toBe(true);
    }
    const views = await db.query(`select relname from pg_class where relnamespace = 'public'::regnamespace and relkind in ('v', 'm')`);
    expect(views.rows).toEqual([]);
  });

  it("gives a signed-out caller no table, and only functions that ask for the server's key", async () => {
    const tables = await db.query(`select table_name from information_schema.role_table_grants where table_schema = 'public' and grantee in ('anon', 'PUBLIC')`);
    expect(tables.rows).toEqual([]);
    const functions = await db.query<{ proname: string }>(
      `select proname from pg_proc where pronamespace = 'public'::regnamespace and has_function_privilege('anon', oid, 'execute')
       and prosrc not like '%check_public_key(p_key)%' order by proname`,
    );
    // cc_ready_* only answer "yes, this update has been run".
    expect(functions.rows.map((r) => r.proname).filter((name) => !name.startsWith("cc_ready_"))).toEqual(["documents_touch_updated_at"]);
  });

  it("pins where every function that runs with full rights looks things up", async () => {
    const loose = await db.query(
      `select proname from pg_proc where pronamespace = 'public'::regnamespace and prosecdef and not coalesce(proconfig::text, '') like '%search_path=%'`,
    );
    expect(loose.rows).toEqual([]);
  });
});

describe("photos bucket", () => {
  it("is private, takes originals (phone, RAW, video) and leaves the size to the project's limit", async () => {
    const bucket = await db.query(`select public, file_size_limit, allowed_mime_types from storage.buckets where id = 'photos'`);
    expect(bucket.rows).toEqual([
      {
        public: false,
        file_size_limit: null,
        // Every type the app keeps as an original, so storage never refuses one the app accepted.
        allowed_mime_types: Object.keys(ORIGINAL_TYPES),
      },
    ]);
  });

  it("can run the originals migration again, and it never doubles the kits bucket's policies", async () => {
    const dir = path.resolve(import.meta.dirname, "../supabase/migrations");
    await db.exec(readFileSync(path.join(dir, "20261205000000_originals_and_account.sql"), "utf8"));
    const kits = await db.query(
      `select count(*)::int as n from pg_policies where schemaname = 'storage' and policyname like '%their own kits'`,
    );
    expect(kits.rows).toEqual([{ n: 4 }]);
    const buckets = await db.query(`select id from storage.buckets order by id`);
    expect(buckets.rows).toEqual([{ id: "kits" }, { id: "photos" }]);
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

describe("kits bucket", () => {
  it("is private and limited to small JSON files", async () => {
    const bucket = await db.query(`select public, file_size_limit, allowed_mime_types from storage.buckets where id = 'kits'`);
    expect(bucket.rows).toEqual([{ public: false, file_size_limit: 65536, allowed_mime_types: ["application/json"] }]);
  });

  it("lets a user keep kits only in their own folder, and nobody else see them", async () => {
    await as(alice, `insert into storage.objects (bucket_id, name) values ('kits', $1)`, [`${ALICE}/p1.json`]);
    await expect(
      as(bob, `insert into storage.objects (bucket_id, name) values ('kits', $1)`, [`${ALICE}/p2.json`]),
    ).rejects.toThrow(/row-level security/);
    await expect(
      as(anon, `insert into storage.objects (bucket_id, name) values ('kits', $1)`, [`${ALICE}/p3.json`]),
    ).rejects.toThrow(/row-level security/);
    await expect(as(alice, `insert into storage.objects (bucket_id, name) values ('kits', 'loose.json')`)).rejects.toThrow(
      /row-level security/,
    );
    const kits = `select name from storage.objects where bucket_id = 'kits'`;
    expect((await as(alice, kits)).rows).toEqual([{ name: `${ALICE}/p1.json` }]);
    expect((await as(bob, kits)).rows).toEqual([]);
    expect((await as(anon, kits)).rows).toEqual([]);
    expect((await as(bob, `delete from storage.objects where bucket_id = 'kits'`)).affectedRows).toBe(0);
    expect((await as(alice, `delete from storage.objects where bucket_id = 'kits'`)).affectedRows).toBe(1);
  });
});

describe("AI usage limits", () => {
  const start = (caller: Caller, kind = "narrative") =>
    as<{ id: string }>(caller, `select public.start_ai_call($1) as id`, [kind]).then((r) => r.rows[0].id);
  const finish = (caller: Caller, id: string, outcome = "ok") =>
    as(caller, `select public.finish_ai_call($1, $2, 100, 50)`, [id, outcome]);

  beforeEach(async () => {
    await db.exec(`delete from public.ai_calls; delete from public.subscriptions;
      update public.ai_limits set calls_per_day_total = 400, stale_after = interval '5 minutes';
      update public.plan_limits set ai_calls_per_day = 40, running_ai_calls = 1;`);
  });

  it("records a user's calls where only they can see them", async () => {
    const id = await start(alice);
    await finish(alice, id);
    const mine = await as(alice, `select kind, outcome, input_tokens from public.ai_calls`);
    expect(mine.rows).toEqual([{ kind: "narrative", outcome: "ok", input_tokens: 100 }]);
    expect((await as(bob, `select * from public.ai_calls`)).rows).toEqual([]);
  });

  it("allows one running call per user, so a double click or parallel request is refused", async () => {
    const first = await start(alice);
    await expect(start(alice)).rejects.toThrow(/cc_busy/);
    await start(bob).then((id) => finish(bob, id));
    await finish(alice, first);
    await expect(start(alice)).resolves.toBeTruthy();
  });

  it("stops blocking after a call is stuck past stale_after, but still counts it", async () => {
    await db.query(`insert into public.ai_calls (user_id, kind, started_at) values ($1, 'narrative', now() - interval '10 minutes')`, [ALICE]);
    await db.exec(`update public.plan_limits set ai_calls_per_day = 2`);
    const id = await start(alice);
    await finish(alice, id);
    await expect(start(alice)).rejects.toThrow(/cc_daily_limit/);
  });

  it("enforces the per-user daily limit, counting failed calls, without affecting others", async () => {
    await db.exec(`update public.plan_limits set ai_calls_per_day = 3`);
    for (const outcome of ["ok", "failed", "ok"]) await finish(alice, await start(alice), outcome);
    await expect(start(alice)).rejects.toThrow(/cc_daily_limit/);
    await expect(start(bob)).resolves.toBeTruthy();
    await db.exec(`update public.ai_calls set started_at = now() - interval '25 hours' where user_id = '${ALICE}'`);
    await expect(start(alice)).resolves.toBeTruthy();
  });

  it("enforces the site-wide daily ceiling", async () => {
    await db.exec(`update public.ai_limits set calls_per_day_total = 2`);
    await finish(alice, await start(alice));
    await finish(bob, await start(bob));
    await expect(start(alice)).rejects.toThrow(/cc_site_limit/);
    await expect(start(bob)).rejects.toThrow(/cc_site_limit/);
  });

  it("cannot be written, refunded or reset directly, and limits cannot be read or changed", async () => {
    const id = await start(alice);
    await finish(alice, id);
    await expect(as(alice, `insert into public.ai_calls (user_id, kind) values ($1, 'x')`, [ALICE])).rejects.toThrow(/permission denied/);
    await expect(as(alice, `delete from public.ai_calls`)).rejects.toThrow(/permission denied/);
    await expect(as(alice, `update public.ai_calls set started_at = now() - interval '2 days'`)).rejects.toThrow(/permission denied/);
    await expect(as(alice, `select * from public.ai_limits`)).rejects.toThrow(/permission denied/);
    await expect(as(alice, `update public.ai_limits set calls_per_user_per_day = 9999`)).rejects.toThrow(/permission denied/);
    // Finishing again, or finishing someone else's call, changes nothing.
    await finish(alice, id, "failed");
    const other = await start(bob);
    await finish(alice, other);
    const rows = await db.query<{ user_id: string; outcome: string | null }>(`select user_id, outcome from public.ai_calls order by started_at`);
    expect(rows.rows).toEqual([
      { user_id: ALICE, outcome: "ok" },
      { user_id: BOB, outcome: null },
    ]);
  });

  it("refuses signed-out callers", async () => {
    await expect(as(anon, `select public.start_ai_call('narrative')`)).rejects.toThrow(/permission denied/);
  });

  it("only accepts plain call kinds", async () => {
    await expect(start(alice, "x; drop table")).rejects.toThrow(/ai_calls_kind_check/);
  });
});

describe("the public site's limits (demo and early access)", () => {
  const KEY = "test-demo-key";
  const visitor = (n: number) => n.toString(16).padStart(32, "0");
  const demo = (v: string, key = KEY) => as(anon, `select public.start_demo_run($1, $2)`, [key, v]);
  const join = (v: string, email: string, key = KEY) => as(anon, `select public.join_waitlist($1, $2, $3)`, [key, v, email]);

  beforeEach(async () => {
    await db.exec(`delete from public.public_hits; delete from public.waitlist;`);
    await db.query(`update public.public_limits set key_hash = encode(sha256(convert_to($1, 'UTF8')), 'hex'), demos_per_visitor_per_day = 3, demos_per_day_total = 300`, [KEY]);
  });

  it("refuses everything until the server's key is set, and refuses a wrong key", async () => {
    await expect(demo(visitor(1), "wrong")).rejects.toThrow(/cc_public_key/);
    await db.exec(`update public.public_limits set key_hash = null`);
    await expect(demo(visitor(1))).rejects.toThrow(/cc_public_key/);
    await expect(join(visitor(1), "a@b.co")).rejects.toThrow(/cc_public_key/);
    const hits = await db.query(`select * from public.public_hits`);
    expect(hits.rows).toEqual([]);
  });

  it("allows three demo runs per visitor a day", async () => {
    for (let i = 0; i < 3; i++) await demo(visitor(1));
    await expect(demo(visitor(1))).rejects.toThrow(/cc_demo_visitor_limit/);
    await demo(visitor(2));
  });

  it("holds a flood of 1,000 runs from changing visitors to the daily total", async () => {
    let allowed = 0;
    for (let i = 0; i < 1000; i++) {
      try {
        await demo(visitor(i));
        allowed++;
      } catch (error) {
        expect(String(error)).toMatch(/cc_demo_daily_limit/);
      }
    }
    expect(allowed).toBe(300);
  }, 60_000);

  it("keeps only the kind, a visitor code and the time, and forgets them after two days", async () => {
    await demo(visitor(7));
    const columns = await db.query<{ column_name: string }>(
      `select column_name from information_schema.columns where table_schema = 'public' and table_name = 'public_hits' order by column_name`,
    );
    expect(columns.rows.map((r) => r.column_name)).toEqual(["at", "id", "kind", "visitor"]);
    await db.exec(`update public.public_hits set at = now() - interval '3 days'`);
    await demo(visitor(8));
    const left = await db.query<{ visitor: string }>(`select visitor from public.public_hits`);
    expect(left.rows).toEqual([{ visitor: visitor(8) }]);
    await expect(demo("not a code")).rejects.toThrow(/public_hits_visitor_check/);
  });

  it("adds an email to the early-access list once, lowercased", async () => {
    await join(visitor(1), "Ana@Studio.com");
    await join(visitor(1), "ana@studio.com");
    const rows = await db.query<{ email: string }>(`select email from public.waitlist`);
    expect(rows.rows).toEqual([{ email: "ana@studio.com" }]);
    for (let i = 0; i < 3; i++) await join(visitor(1), `x${i}@studio.com`);
    await expect(join(visitor(1), "y@studio.com")).rejects.toThrow(/cc_waitlist_limit/);
  });

  it("gives visitors and accounts no direct access to the tables", async () => {
    for (const table of ["public_limits", "public_hits", "waitlist"]) {
      await expect(as(anon, `select * from public.${table}`)).rejects.toThrow(/permission denied/);
      await expect(as(alice, `select * from public.${table}`)).rejects.toThrow(/permission denied/);
    }
    await expect(as(anon, `select public.check_public_key('x')`)).rejects.toThrow(/permission denied/);
  });
});

describe("the founder's funnel numbers", () => {
  const KEY = "test-demo-key";
  const v = (n: number) => n.toString(16).padStart(32, "0");

  beforeEach(async () => {
    await db.exec(`delete from public.site_visits; delete from public.site_daily; delete from public.app_events;`);
    await db.query(`update public.public_limits set key_hash = encode(sha256(convert_to($1, 'UTF8')), 'hex')`, [KEY]);
  });

  it("counts each website visitor once a day, keeps only daily counts after two days, and needs the key", async () => {
    await as(anon, `select public.record_site_visit($1, $2, 'view')`, [KEY, v(1)]);
    await as(anon, `select public.record_site_visit($1, $2, 'view')`, [KEY, v(1)]);
    await as(anon, `select public.record_site_visit($1, $2, 'view')`, [KEY, v(2)]);
    await expect(as(anon, `select public.record_site_visit('wrong', $1, 'view')`, [v(3)])).rejects.toThrow(/cc_public_key/);
    await db.exec(`update public.site_visits set day = current_date - 5`);
    await as(anon, `select public.record_site_visit($1, $2, 'demo')`, [KEY, v(9)]);
    const daily = await db.query(`select kind, visitors from public.site_daily`);
    expect(daily.rows).toEqual([{ kind: "view", visitors: 2 }]);
    const left = await db.query(`select kind from public.site_visits`);
    expect(left.rows).toEqual([{ kind: "demo" }]);
  });

  it("records a signed-in person's events only for themselves, with no room for content", async () => {
    await as(alice, `select public.record_app_event('active')`);
    await as(alice, `select public.record_app_event('active')`);
    await as(alice, `select public.record_app_event('qs_finish', 4)`);
    await expect(as(alice, `select public.record_app_event('my caption text')`)).rejects.toThrow(/app_events_kind_check/);
    await expect(as(anon, `select public.record_app_event('active')`)).rejects.toThrow(/permission denied/);
    await expect(as(alice, `select * from public.app_events`)).rejects.toThrow(/permission denied/);
    const rows = await db.query<{ user_id: string; kind: string }>(`select user_id, kind from public.app_events order by id`);
    expect(rows.rows).toEqual([
      { user_id: ALICE, kind: "active" },
      { user_id: ALICE, kind: "qs_finish" },
    ]);
    const columns = await db.query<{ column_name: string; data_type: string }>(
      `select column_name, data_type from information_schema.columns where table_schema = 'public' and table_name = 'app_events' order by column_name`,
    );
    // Only a name, when, whose and one number: no text column can carry writing or an email.
    expect(columns.rows.filter((c) => c.data_type === "text").map((c) => c.column_name)).toEqual(["kind"]);
  });

  it("reports counts only, to the server alone", async () => {
    await as(alice, `select public.record_app_event('active')`);
    await as(bob, `select public.record_app_event('active')`);
    await as(alice, `select public.record_app_event('approve', 1)`);
    await as(bob, `select public.record_app_event('approve', 3)`);
    await as(anon, `select public.record_site_visit($1, $2, 'view')`, [KEY, v(1)]);
    await expect(as(alice, `select public.funnel_report('wrong')`)).rejects.toThrow(/cc_public_key/);
    const { rows } = await as<{ r: Record<string, unknown> }>(anon, `select public.funnel_report($1, 28) as r`, [KEY]);
    const report = rows[0].r;
    const text = JSON.stringify(report);
    expect(text).not.toContain(ALICE);
    expect(text).not.toContain(BOB);
    expect(text).not.toContain(v(1));
    expect(report.app).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ kind: "active", people: 2 }),
        expect.objectContaining({ kind: "approve", events: 2, total: 4, ones: 1 }),
      ]),
    );
    expect(report.site).toEqual([expect.objectContaining({ kind: "view", visitors: 1 })]);
  });

  it("counts people who came back the week after", async () => {
    await db.query(
      `insert into public.app_events (user_id, kind, day) values
        ($1, 'active', current_date - 7), ($1, 'active', current_date), ($2, 'active', current_date)`,
      [ALICE, BOB],
    );
    const { rows } = await as<{ r: { weeks: { week: string; active: number; returning: number }[] } }>(anon, `select public.funnel_report($1, 28) as r`, [KEY]);
    expect(rows[0].r.weeks.at(-1)).toMatchObject({ active: 2, returning: 1 });
  });
});

describe("plans: trial, shoots a month, AI allowance and billing", () => {
  const KEY = "test-demo-key";
  const myPlan = (caller: Caller) =>
    as<{ p: Record<string, unknown> }>(caller, `select public.my_plan() as p`).then((r) => r.rows[0].p);
  const shoot = (caller: Caller) => as(caller, `select public.start_shoot()`);
  const apply = (customer: string, plan: string, status: string, key = KEY) =>
    as(anon, `select public.billing_apply($1, $2, 'sub_1', $3, $4, 'month', now() + interval '30 days', false) as found`, [
      key,
      customer,
      plan,
      status,
    ]).then((r) => (r.rows[0] as { found: boolean }).found);
  const endTrial = (user: string) =>
    db.query(`update public.subscriptions set trial_ends_at = now() - interval '1 day' where user_id = $1`, [user]);

  beforeEach(async () => {
    await db.exec(`delete from public.subscriptions; delete from public.shoot_starts; delete from public.ai_calls;
      update public.plan_limits set shoots_per_month = 3, ai_calls_per_day = 25, running_ai_calls = 1 where plan = 'free';
      update public.plan_limits set shoots_per_month = 30, ai_calls_per_day = 80, running_ai_calls = 1 where plan = 'creator';
      update public.plan_limits set shoots_per_month = 300, ai_calls_per_day = 200, running_ai_calls = 2 where plan = 'studio';
      update public.ai_limits set calls_per_day_total = 4000;`);
    await db.query(`update public.public_limits set key_hash = encode(sha256(convert_to($1, 'UTF8')), 'hex')`, [KEY]);
  });

  it("starts every new account on a 14-day Studio trial, then Free", async () => {
    const first = await myPlan(alice);
    expect(first).toMatchObject({ plan: "studio", source: "trial", shootsLimit: 300, clientVoices: 25, hasBilling: false });
    const days = (Date.parse(first.trialEndsAt as string) - Date.now()) / 86_400_000;
    expect(days).toBeGreaterThan(13.9);
    await endTrial(ALICE);
    expect(await myPlan(alice)).toMatchObject({ plan: "free", source: "free", shootsLimit: 3, aiLimit: 25 });
  });

  it("allows Free 3 shoots in 30 days, counting deleted ones, and frees one as each passes 30 days", async () => {
    await myPlan(alice);
    await endTrial(ALICE);
    for (let i = 0; i < 3; i++) await shoot(alice);
    await expect(shoot(alice)).rejects.toThrow(/cc_shoot_limit/);
    expect(await myPlan(alice)).toMatchObject({ shootsUsed: 3 });
    await expect(shoot(bob)).resolves.toBeTruthy();
    await db.query(`update public.shoot_starts set at = now() - interval '31 days' where id = (select min(id) from public.shoot_starts where user_id = $1)`, [ALICE]);
    await expect(shoot(alice)).resolves.toBeTruthy();
  });

  it("gives each plan its own AI allowance, and Studio two calls at once", async () => {
    await db.exec(`update public.plan_limits set ai_calls_per_day = 1 where plan = 'free'`);
    await myPlan(alice);
    const one = await as<{ id: string }>(alice, `select public.start_ai_call('narrative') as id`);
    await expect(as(alice, `select public.start_ai_call('narrative')`)).resolves.toBeTruthy();
    await as(alice, `select public.finish_ai_call($1, 'ok')`, [one.rows[0].id]);
    await endTrial(ALICE);
    await db.exec(`update public.ai_calls set finished_at = now()`);
    await expect(as(alice, `select public.start_ai_call('narrative')`)).rejects.toThrow(/cc_daily_limit/);
  });

  it("can't be changed by the person: no writes, no billing functions without the server's key", async () => {
    await myPlan(alice);
    await expect(as(alice, `update public.subscriptions set plan = 'studio', status = 'active'`)).rejects.toThrow(/permission denied/);
    await expect(as(alice, `insert into public.shoot_starts (user_id) values ($1)`, [ALICE])).rejects.toThrow(/permission denied/);
    await expect(as(alice, `delete from public.shoot_starts`)).rejects.toThrow(/permission denied/);
    await expect(as(alice, `select * from public.plan_limits`)).rejects.toThrow(/permission denied/);
    await expect(as(alice, `select public.billing_link_customer('wrong', 'cus_abc')`)).rejects.toThrow(/cc_public_key/);
    await expect(as(alice, `select public.billing_apply($1, 'cus_abc', 'sub_1', 'studio', 'active', 'month', null, false)`, [KEY])).rejects.toThrow(
      /permission denied/,
    );
    await expect(as(anon, `select public.my_plan()`)).rejects.toThrow(/permission denied/);
    await expect(as(anon, `select public.start_shoot()`)).rejects.toThrow(/permission denied/);
    expect((await as(bob, `select * from public.subscriptions`)).rows).toEqual([]);
  });

  it("links a Stripe customer once, and never to a second account", async () => {
    await as(alice, `select public.billing_link_customer($1, 'cus_alice')`, [KEY]);
    await as(alice, `select public.billing_link_customer($1, 'cus_alice')`, [KEY]);
    await expect(as(alice, `select public.billing_link_customer($1, 'cus_other')`, [KEY])).rejects.toThrow(/cc_customer_taken/);
    await expect(as(bob, `select public.billing_link_customer($1, 'cus_alice')`, [KEY])).rejects.toThrow(/unique/);
    expect(await myPlan(alice)).toMatchObject({ hasBilling: true });
  });

  it("follows what Stripe reports: paid, a grace period while a card is retried, then Free when it ends", async () => {
    await as(alice, `select public.billing_link_customer($1, 'cus_alice')`, [KEY]);
    await endTrial(ALICE);
    expect(await apply("cus_alice", "creator", "active")).toBe(true);
    expect(await myPlan(alice)).toMatchObject({ plan: "creator", source: "paid", shootsLimit: 30, status: "active" });
    await apply("cus_alice", "creator", "past_due");
    expect(await myPlan(alice)).toMatchObject({ plan: "creator", source: "paid" });
    await apply("cus_alice", "free", "canceled");
    expect(await myPlan(alice)).toMatchObject({ plan: "free", source: "free" });
    expect(await apply("cus_nobody", "studio", "active")).toBe(false);
    await expect(apply("cus_alice", "studio", "active", "wrong")).rejects.toThrow(/cc_public_key/);
  });

  it("keeps the trial when it is higher than what's paid, and a founder's gift on top of Free", async () => {
    await as(alice, `select public.billing_link_customer($1, 'cus_alice')`, [KEY]);
    await apply("cus_alice", "creator", "active");
    expect(await myPlan(alice)).toMatchObject({ plan: "studio", source: "trial", paidPlan: "creator" });
    await endTrial(ALICE);
    await db.query(`update public.subscriptions set granted_plan = 'studio' where user_id = $1`, [ALICE]);
    expect(await myPlan(alice)).toMatchObject({ plan: "studio", source: "gift" });
  });

  it("removes the plan and shoot counts with the account", async () => {
    const CAROL = "cccccccc-cccc-4ccc-8ccc-cccccccccccc";
    await db.query(`insert into auth.users (id) values ($1)`, [CAROL]);
    await shoot({ role: "authenticated", user: CAROL });
    await db.query(`delete from auth.users where id = $1`, [CAROL]);
    const left = await db.query(`select 1 from public.subscriptions where user_id = $1 union all select 1 from public.shoot_starts where user_id = $1`, [CAROL]);
    expect(left.rows).toEqual([]);
  });
});

describe("client review links", () => {
  const KEY = "test-demo-key";
  const PROJECT = "dddddddd-dddd-4ddd-8ddd-dddddddddddd";
  const hash = (token: string) => createHash("sha256").update(token).digest("hex");
  const snapshot = JSON.stringify({ v: 1, shoot: "Alice wedding", from: "Alice", posts: [{ id: "post", caption: "Hi", photos: [] }] });
  const make = (caller: Caller, token: string, project = PROJECT) =>
    as(caller, `select public.create_review_link($1, $2, $3::jsonb, 14) as id`, [project, hash(token), snapshot]);
  const open = (token: string, key = KEY) =>
    as<{ r: Record<string, unknown> | null }>(anon, `select public.open_review_link($1, $2) as r`, [key, token]).then((r) => r.rows[0].r);
  const answer = (token: string, post = "post", verdict = "approve", comment = "") =>
    as(anon, `select public.answer_review_link($1, $2, $3, $4, $5, 'Ana')`, [KEY, token, post, verdict, comment]);
  const endTrial = (user: string) => db.query(`update public.subscriptions set trial_ends_at = now() - interval '1 day' where user_id = $1`, [user]);

  beforeEach(async () => {
    await db.exec(`delete from public.review_answers; delete from public.review_links; delete from public.subscriptions;`);
    await db.query(`update public.public_limits set key_hash = encode(sha256(convert_to($1, 'UTF8')), 'hex')`, [KEY]);
  });

  it("are made only on Studio (the trial counts), checked in the database", async () => {
    await expect(make(alice, "t1")).resolves.toBeTruthy();
    await endTrial(ALICE);
    await expect(make(alice, "t2")).rejects.toThrow(/cc_needs_studio/);
    await db.query(`update public.subscriptions set granted_plan = 'studio' where user_id = $1`, [ALICE]);
    await expect(make(alice, "t3")).resolves.toBeTruthy();
    await expect(as(anon, `select public.create_review_link($1, $2, '{}'::jsonb, 14)`, [PROJECT, hash("t4")])).rejects.toThrow(/permission denied/);
  });

  it("open for a signed-out client only through the server's key, and only while they work", async () => {
    await make(alice, "token-a");
    await expect(open("token-a", "wrong")).rejects.toThrow(/cc_public_key/);
    expect(await open("token-a")).toMatchObject({ snapshot: { shoot: "Alice wedding" }, answers: [] });
    expect(await open("never-made")).toBeNull();
    await make(alice, "token-b");
    expect(await open("token-a")).toBeNull();
    await db.query(`update public.review_links set expires_at = now() - interval '1 second', created_at = now() - interval '2 days' where token_hash = $1`, [hash("token-b")]);
    expect(await open("token-b")).toBeNull();
    await expect(answer("token-b")).rejects.toThrow(/cc_review_link_gone/);
  });

  it("record answers, show the latest per post, and cap how many a link takes", async () => {
    await make(alice, "token-a");
    await answer("token-a", "post", "changes", "Use the cake photo");
    await answer("token-a", "post", "approve");
    expect(await open("token-a")).toMatchObject({ answers: [{ post: "post", verdict: "approve", name: "Ana" }] });
    await expect(answer("token-a", "post", "maybe")).rejects.toThrow(/check/);
    for (let i = 2; i < 60; i++) await answer("token-a");
    await expect(answer("token-a")).rejects.toThrow(/cc_review_answer_limit/);
  });

  it("are seen only by their owner, and can't be written directly", async () => {
    await make(alice, "token-a");
    await answer("token-a");
    expect((await as(alice, `select project_id from public.review_links`)).rows).toEqual([{ project_id: PROJECT }]);
    expect((await as(alice, `select verdict from public.review_answers`)).rows).toEqual([{ verdict: "approve" }]);
    expect((await as(bob, `select * from public.review_links`)).rows).toEqual([]);
    expect((await as(bob, `select * from public.review_answers`)).rows).toEqual([]);
    await expect(as(anon, `select * from public.review_links`)).rejects.toThrow(/permission denied/);
    await expect(as(alice, `update public.review_links set expires_at = now() + interval '1 year'`)).rejects.toThrow(/permission denied/);
    await expect(as(alice, `insert into public.review_answers (link_id, user_id, post, verdict) select id, user_id, 'post', 'approve' from public.review_links`)).rejects.toThrow(
      /permission denied/,
    );
    await expect(as(anon, `select public.live_review_link('token-a')`)).rejects.toThrow(/permission denied/);
  });

  it("are switched off by their owner only, and deleted with the account", async () => {
    await make(alice, "token-a");
    await as(bob, `select public.revoke_review_links($1)`, [PROJECT]);
    expect(await open("token-a")).not.toBeNull();
    await as(alice, `select public.revoke_review_links($1)`, [PROJECT]);
    expect(await open("token-a")).toBeNull();
    const CAROL = "eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee";
    await db.query(`insert into auth.users (id) values ($1)`, [CAROL]);
    await make({ role: "authenticated", user: CAROL }, "token-c");
    await answer("token-c");
    await db.query(`delete from auth.users where id = $1`, [CAROL]);
    const left = await db.query(`select 1 from public.review_links where user_id = $1 union all select 1 from public.review_answers where user_id = $1`, [CAROL]);
    expect(left.rows).toEqual([]);
  });
});

describe("publishing: connected accounts and scheduled posts", () => {
  const KEY = "test-demo-key";
  const SEALED = "v1.sealed-by-the-server";
  const connect = (caller: Caller, platform = "instagram") =>
    as(caller, `select public.save_social_account($1, 'acct-1', 'Alice Photo', '@alice', '{}'::jsonb, $2, now() + interval '60 days')`, [platform, SEALED]);
  const post = (at = new Date(Date.now() + 86_400_000).toISOString(), platform = "instagram") =>
    JSON.stringify([{ platform, project_id: "p1", project_name: "Alice wedding", body: "Hello", media: [{ url: "https://x.test/a.jpg" }], publish_at: at }]);
  const schedule = (caller: Caller, posts: string) => as<{ id: string }>(caller, `select public.schedule_posts($1::jsonb) as id`, [posts]);
  const claim = (key = KEY) =>
    as<{ r: { post: Record<string, unknown>; account: Record<string, unknown> | null; studio: boolean }[] }>(anon, `select public.claim_due_posts($1, 5) as r`, [key]).then(
      (r) => r.rows[0].r,
    );
  const finish = (id: string, outcome: string, error: string | null = null) =>
    as(anon, `select public.finish_scheduled_post($1, $2, $3, 'ext-1', 'https://instagram.com/p/1', $4, null)`, [KEY, id, outcome, error]);
  const endTrial = (user: string) => db.query(`update public.subscriptions set trial_ends_at = now() - interval '1 day' where user_id = $1`, [user]);
  const nowIso = () => new Date(Date.now() - 1000).toISOString();

  beforeEach(async () => {
    await db.exec(`delete from public.scheduled_posts; delete from public.social_accounts; delete from public.subscriptions; delete from public.push_subscriptions;`);
    await db.query(`update public.public_limits set key_hash = encode(sha256(convert_to($1, 'UTF8')), 'hex')`, [KEY]);
  });

  it("connects and schedules only on Studio, checked in the database", async () => {
    await connect(alice);
    await schedule(alice, post());
    await endTrial(ALICE);
    await expect(connect(alice, "threads")).rejects.toThrow(/cc_needs_studio/);
    await expect(schedule(alice, post())).rejects.toThrow(/cc_needs_studio/);
    // Disconnecting and canceling still work after Studio ends.
    await as(alice, `select public.remove_social_account('instagram')`);
    expect((await as(alice, `select * from public.social_accounts`)).rows).toEqual([]);
  });

  it("keeps each person's accounts and posts to themselves, and can't be written directly", async () => {
    await connect(alice);
    await schedule(alice, post());
    expect((await as(alice, `select tokens from public.social_accounts`)).rows).toEqual([{ tokens: SEALED }]);
    expect((await as(bob, `select * from public.social_accounts`)).rows).toEqual([]);
    expect((await as(bob, `select * from public.scheduled_posts`)).rows).toEqual([]);
    await expect(as(anon, `select * from public.scheduled_posts`)).rejects.toThrow(/permission denied/);
    await expect(as(alice, `update public.scheduled_posts set status = 'published'`)).rejects.toThrow(/permission denied/);
    await expect(as(alice, `insert into public.social_accounts (user_id, platform, account_id, tokens) values ($1, 'x', 'a', 'v1.x')`, [ALICE])).rejects.toThrow(
      /permission denied/,
    );
    await expect(connect(alice, "myspace")).rejects.toThrow(/check/);
    await expect(as(alice, `select public.save_social_account('x', 'a', 'n', null, '{}'::jsonb, 'plain-token', null)`)).rejects.toThrow(/check/);
    // Bob can't cancel or move Alice's post.
    const { rows } = await as<{ id: string }>(alice, `select id from public.scheduled_posts`);
    await as(bob, `select public.cancel_scheduled_post($1)`, [rows[0].id]);
    expect((await as(alice, `select status from public.scheduled_posts`)).rows).toEqual([{ status: "scheduled" }]);
  });

  it("refuses times too far ahead or long past, and more than 300 waiting", async () => {
    await expect(schedule(alice, post(new Date(Date.now() + 70 * 86_400_000).toISOString()))).rejects.toThrow(/cc_schedule_time/);
    await expect(schedule(alice, post(new Date(Date.now() - 2 * 3_600_000).toISOString()))).rejects.toThrow(/cc_schedule_time/);
    const many = JSON.stringify(
      Array.from({ length: 50 }, () => ({ platform: "x", project_id: "p", body: "hi", publish_at: new Date(Date.now() + 86_400_000).toISOString() })),
    );
    for (let i = 0; i < 6; i++) await schedule(alice, many);
    await expect(schedule(alice, post(new Date(Date.now() + 86_400_000).toISOString()))).rejects.toThrow(/cc_schedule_limit/);
  });

  it("hands due posts to the server once, with the account, only with the server's key", async () => {
    await connect(alice);
    await schedule(alice, post(nowIso()));
    await schedule(alice, post(new Date(Date.now() + 86_400_000).toISOString()));
    await expect(claim("wrong")).rejects.toThrow(/cc_public_key/);
    const due = await claim();
    expect(due).toHaveLength(1);
    expect(due[0]).toMatchObject({ studio: true, account: { tokens: SEALED, platform: "instagram" }, post: { status: "publishing", attempts: 1 } });
    expect(await claim()).toEqual([]);
    await finish(due[0].post.id as string, "published");
    expect((await as(alice, `select status, url from public.scheduled_posts where published_at is not null`)).rows).toEqual([
      { status: "published", url: "https://instagram.com/p/1" },
    ]);
  });

  it("says when someone has left Studio, retries later when asked, and never resends a post stuck halfway", async () => {
    await connect(alice);
    await schedule(alice, post(nowIso()));
    await endTrial(ALICE);
    const [due] = await claim();
    expect(due.studio).toBe(false);
    await finish(due.post.id as string, "retry");
    await db.query(`update public.scheduled_posts set publish_at = now() - interval '1 second'`);
    const [again] = await claim();
    expect(again.post.attempts).toBe(2);
    await db.query(`update public.scheduled_posts set claimed_at = now() - interval '11 minutes'`);
    expect(await claim()).toEqual([]);
    expect((await as(alice, `select status from public.scheduled_posts`)).rows).toEqual([{ status: "failed" }]);
  });

  it("never sends a post that asks first or goes by hand: it waits for the person, once, with who to tell", async () => {
    await db.exec(`alter table auth.users add column if not exists email text`);
    await db.query(`update auth.users set email = 'alice@example.com' where id = $1`, [ALICE]);
    await connect(alice);
    const ask = JSON.stringify([{ platform: "instagram", mode: "ask", project_id: "p1", body: "Ask me", media: [{ url: "https://x.test/a.jpg" }], publish_at: nowIso() }]);
    const hand = JSON.stringify([{ platform: "tiktok", mode: "hand", project_id: "p1", body: "By hand", publish_at: nowIso() }]);
    await schedule(alice, ask);
    await schedule(alice, hand);
    // TikTok and the blog can only be by hand.
    await expect(schedule(alice, JSON.stringify([{ platform: "tiktok", project_id: "p1", body: "x", publish_at: nowIso() }]))).rejects.toThrow(/check/);
    await as(alice, `select public.save_push_subscription('https://push.example/abc', 'key-1', 'auth-1')`);

    expect(await claim()).toEqual([]);
    const readyAs = (key = KEY) =>
      as<{ r: { post: Record<string, unknown>; email: string; devices: unknown[]; studio: boolean }[] }>(anon, `select public.claim_ready_posts($1, 20) as r`, [key]).then(
        (r) => r.rows[0].r,
      );
    await expect(readyAs("wrong")).rejects.toThrow(/cc_public_key/);
    const ready = (await readyAs()).sort((a, b) => String(a.post.platform).localeCompare(String(b.post.platform)));
    expect(ready.map((r) => [r.post.platform, r.post.status, r.post.mode])).toEqual([
      ["instagram", "waiting", "ask"],
      ["tiktok", "waiting", "hand"],
    ]);
    expect(ready[0]).toMatchObject({ email: "alice@example.com", studio: true, devices: [{ endpoint: "https://push.example/abc", p256dh: "key-1", auth: "auth-1" }] });
    expect(await readyAs()).toEqual([]);

    // Post it: goes out on the next run. A by-hand post can't be "posted" by the app.
    const askId = ready[0].post.id as string;
    const handId = ready[1].post.id as string;
    await as(bob, `select public.approve_scheduled_post($1)`, [askId]);
    expect(await claim()).toEqual([]);
    await as(alice, `select public.approve_scheduled_post($1, 'Edited')`, [handId]);
    await as(alice, `select public.approve_scheduled_post($1, 'Edited')`, [askId]);
    const [due] = await claim();
    expect(due.post).toMatchObject({ id: askId, mode: "auto", body: "Edited", status: "publishing" });

    await as(bob, `select public.mark_posted_by_hand($1, 'https://tiktok.com/@a/1')`, [handId]);
    await as(alice, `select public.mark_posted_by_hand($1, 'javascript:alert(1)')`, [handId]);
    expect((await as(alice, `select status, url, body from public.scheduled_posts where id = $1`, [handId])).rows).toEqual([
      { status: "published", url: null, body: "By hand" },
    ]);
  });

  it("keeps each person's devices to themselves, and forgets one only with the server's key", async () => {
    await as(alice, `select public.save_push_subscription('https://push.example/one', 'k', 'a')`);
    expect((await as(alice, `select endpoint from public.push_subscriptions`)).rows).toEqual([{ endpoint: "https://push.example/one" }]);
    expect((await as(bob, `select endpoint from public.push_subscriptions`)).rows).toEqual([]);
    await expect(as(alice, `insert into public.push_subscriptions (endpoint, user_id, p256dh, auth) values ('https://x', $1, 'k', 'a')`, [ALICE])).rejects.toThrow(
      /permission denied/,
    );
    await expect(as(alice, `select public.save_push_subscription('http://plain.example/one', 'k', 'a')`)).rejects.toThrow(/check/);
    await as(bob, `select public.remove_push_subscription('https://push.example/one')`);
    await expect(as(anon, `select public.forget_push_subscription('wrong', 'https://push.example/one')`)).rejects.toThrow(/cc_public_key/);
    expect((await as(alice, `select count(*)::int as n from public.push_subscriptions`)).rows).toEqual([{ n: 1 }]);
    await as(anon, `select public.forget_push_subscription($1, 'https://push.example/one')`, [KEY]);
    expect((await as(alice, `select count(*)::int as n from public.push_subscriptions`)).rows).toEqual([{ n: 0 }]);
  });

  it("removes accounts and posts with the account", async () => {
    const CAROL = "ffffffff-ffff-4fff-8fff-ffffffffffff";
    const carol: Caller = { role: "authenticated", user: CAROL };
    await db.query(`insert into auth.users (id) values ($1)`, [CAROL]);
    await connect(carol);
    await schedule(carol, post());
    await db.query(`delete from auth.users where id = $1`, [CAROL]);
    const left = await db.query(`select 1 from public.social_accounts where user_id = $1 union all select 1 from public.scheduled_posts where user_id = $1`, [CAROL]);
    expect(left.rows).toEqual([]);
  });
});

describe("the admin board", () => {
  const KEY = "test-demo-key";

  beforeEach(async () => {
    await db.query(`update public.public_limits set key_hash = encode(sha256(convert_to($1, 'UTF8')), 'hex')`, [KEY]);
    await db.exec(`delete from public.admins; delete from public.feedback;`);
    await db.query(`select public.make_admin('alice@example.com')`);
  });

  it("opens only for an admin's own session with the server's key", async () => {
    const people = await as<{ p: { email: string; source: string }[] }>(alice, `select public.admin_people($1) as p`, [KEY]);
    expect(people.rows[0].p.map((x) => x.email).sort()).toEqual(expect.arrayContaining(["alice@example.com", "bob@example.com"]));
    await expect(as(bob, `select public.admin_people($1)`, [KEY])).rejects.toThrow(/cc_not_admin/);
    await expect(as(alice, `select public.admin_people('wrong')`)).rejects.toThrow(/cc_public_key/);
    await expect(as(anon, `select public.admin_people($1)`, [KEY])).rejects.toThrow(/permission denied/);
    await expect(as(alice, `select public.make_admin('bob@example.com')`)).rejects.toThrow(/permission denied/);
    await expect(as(alice, `select * from public.admins`)).rejects.toThrow(/permission denied/);
  });

  it("returns counts and plan details, never anything anyone made", async () => {
    await as(bob, `select public.my_plan()`);
    const people = await as<{ p: Record<string, unknown>[] }>(alice, `select public.admin_people($1) as p`, [KEY]);
    const b = people.rows[0].p.find((x) => x.email === "bob@example.com")!;
    expect(b.source).toBe("trial");
    expect(Object.keys(b).sort()).toEqual(
      [
        "admin", "ai30", "aiToday", "aiTotal", "approvals30", "cancelAtPeriodEnd", "createdAt", "email", "feedback", "grantedPlan", "id",
        "interval", "lastActiveDay", "lastSignInAt", "paidPlan", "periodEnd", "plan", "shoots30", "shootsTotal", "signInMethods", "source",
        "status", "stripeCustomerId", "trialEndsAt",
      ].sort(),
    );
    const usage = await as<{ u: { funnel: { accounts: number } } }>(alice, `select public.admin_usage($1, 28) as u`, [KEY]);
    expect(usage.rows[0].u.funnel.accounts).toBeGreaterThanOrEqual(2);
  });

  it("keeps feedback in the inbox, which only an admin reads and marks done", async () => {
    await as(bob, `select public.send_feedback('/home', 'The rewrite button is hard to find')`);
    await expect(as(anon, `select public.send_feedback('/home', 'x')`)).rejects.toThrow(/permission denied/);
    await expect(as(bob, `select * from public.feedback`)).rejects.toThrow(/permission denied/);
    await expect(as(bob, `select public.admin_feedback($1)`, [KEY])).rejects.toThrow(/cc_not_admin/);
    const inbox = await as<{ f: { open: number; items: { id: number; email: string; message: string }[] } }>(alice, `select public.admin_feedback($1) as f`, [KEY]);
    expect(inbox.rows[0].f.open).toBe(1);
    expect(inbox.rows[0].f.items[0]).toMatchObject({ email: "bob@example.com", message: "The rewrite button is hard to find" });
    await as(alice, `select public.admin_feedback_done($1, $2)`, [KEY, inbox.rows[0].f.items[0].id]);
    const after = await as<{ f: { open: number; done: number } }>(alice, `select public.admin_feedback($1, true) as f`, [KEY]);
    expect(after.rows[0].f).toMatchObject({ open: 0, done: 1 });
    for (let i = 0; i < 9; i++) await as(bob, `select public.send_feedback('/home', 'again')`);
    await expect(as(bob, `select public.send_feedback('/home', 'one too many')`)).rejects.toThrow(/cc_feedback_limit/);
  });
});

describe("deleting an account", () => {
  it("forgets a deleted person's email in feedback, the early-access list and requests, and nobody else's", async () => {
    const CARA = "dddddddd-dddd-4ddd-8ddd-dddddddddddd";
    await db.exec(`delete from public.feedback`); // Bob used up his notes for the day above
    await db.query(`insert into auth.users (id, email) values ($1, 'Cara@Example.com')`, [CARA]);
    for (const [id, email] of [[CARA, "cara@example.com"], [BOB, "bob@example.com"]]) {
      await as({ role: "authenticated", user: id }, `select public.send_feedback('/', 'a note from ' || $1)`, [email]);
      await db.query(`insert into public.waitlist (email) values ($1) on conflict do nothing`, [email]);
      await db.query(`insert into public.access_requests (email, source) values ($1, 'form') on conflict do nothing`, [email]);
    }
    await db.query(`delete from auth.users where id = $1`, [CARA]);
    const notes = await db.query(`select email from public.feedback where message like 'a note from %' order by id`);
    expect(notes.rows).toEqual([{ email: null }, { email: "bob@example.com" }]);
    for (const table of ["waitlist", "access_requests"]) {
      const left = await db.query(`select email from public.${table} where email in ('cara@example.com', 'bob@example.com')`);
      expect(left.rows, table).toEqual([{ email: "bob@example.com" }]);
    }
    await db.exec(`delete from public.feedback; delete from public.waitlist; delete from public.access_requests; delete from public.audit_log;`);
  });

  it("still deletes the account when one of those lists is missing", async () => {
    const DAN = "eeeeeeee-1111-4eee-8eee-eeeeeeeeeeee";
    await db.query(`insert into auth.users (id, email) values ($1, 'dan@example.com')`, [DAN]);
    await db.query(`insert into public.access_requests (email, source) values ('dan@example.com', 'form')`);
    await db.exec(`alter table public.waitlist rename to waitlist_away`);
    await db.query(`delete from auth.users where id = $1`, [DAN]);
    await db.exec(`alter table public.waitlist_away rename to waitlist`);
    expect((await db.query(`select 1 from auth.users where id = $1`, [DAN])).rows).toEqual([]);
    expect((await db.query(`select 1 from public.access_requests where email = 'dan@example.com'`)).rows).toEqual([]);
    await db.exec(`delete from public.audit_log`);
  });
});

describe("invites and testers", () => {
  const KEY = "test-demo-key";
  const V1 = "a".repeat(32);
  const V2 = "b".repeat(32);

  beforeEach(async () => {
    await db.query(`update public.public_limits set key_hash = encode(sha256(convert_to($1, 'UTF8')), 'hex')`, [KEY]);
    await db.exec(`delete from public.admins; delete from public.access_requests; delete from public.invite_codes;
      delete from public.tester_requests; delete from public.public_hits;`);
    await db.query(`select public.make_admin('alice@example.com')`);
  });

  it("records a request once, never for an account, and only the server may", async () => {
    const first = await as<{ r: boolean }>(anon, `select public.request_access($1, $2, 'New@Studio.com', 'sign_in') as r`, [KEY, V1]);
    expect(first.rows[0].r).toBe(true);
    const again = await as<{ r: boolean }>(anon, `select public.request_access($1, $2, 'new@studio.com', 'form', 'I shoot weddings') as r`, [KEY, V1]);
    expect(again.rows[0].r).toBe(false);
    const member = await as<{ r: boolean }>(anon, `select public.request_access($1, $2, 'bob@example.com', 'sign_in') as r`, [KEY, V1]);
    expect(member.rows[0].r).toBe(false);
    await expect(as(anon, `select public.request_access('wrong', $1, 'x@y.com', 'form')`, [V1])).rejects.toThrow(/cc_public_key/);
    await expect(as(anon, `select * from public.access_requests`)).rejects.toThrow(/permission denied/);
    for (let i = 0; i < 2; i++) await as(anon, `select public.request_access($1, $2, $3, 'form')`, [KEY, V1, `p${i}@x.com`]);
    await expect(as(anon, `select public.request_access($1, $2, 'late@x.com', 'form')`, [KEY, V1])).rejects.toThrow(/cc_access_limit/);

    const list = await as<{ r: { waiting: number; items: { email: string; note: string; attempts: number }[] } }>(
      alice, `select public.admin_requests($1) as r`, [KEY]);
    expect(list.rows[0].r.waiting).toBe(3);
    expect(list.rows[0].r.items.find((x) => x.email === "new@studio.com")).toMatchObject({ note: "I shoot weddings", attempts: 2 });
    await expect(as(bob, `select public.admin_requests($1)`, [KEY])).rejects.toThrow(/cc_not_admin/);

    await as(alice, `select public.admin_decide_request($1, 'new@studio.com', true)`, [KEY]);
    const approved = await as<{ r: { items: { email: string }[] } }>(alice, `select public.admin_requests($1, 'approved') as r`, [KEY]);
    expect(approved.rows[0].r.items.map((x) => x.email)).toEqual(["new@studio.com"]);
  });

  it("lets a working code in, up to its uses, and limits guessing", async () => {
    await as(alice, `select public.admin_save_code($1, 'spring-26', 'Workshop', 1, null)`, [KEY]);
    await expect(as(bob, `select public.admin_save_code($1, 'NOPE', null, 1, null)`, [KEY])).rejects.toThrow(/cc_not_admin/);
    const ok = await as<{ r: boolean }>(anon, `select public.redeem_invite_code($1, $2, ' spring-26 ', 'one@x.com') as r`, [KEY, V1]);
    expect(ok.rows[0].r).toBe(true);
    const full = await as<{ r: boolean }>(anon, `select public.redeem_invite_code($1, $2, 'SPRING-26', 'two@x.com') as r`, [KEY, V1]);
    expect(full.rows[0].r).toBe(false);
    // Someone already let in doesn't use a place.
    const repeat = await as<{ r: boolean }>(anon, `select public.redeem_invite_code($1, $2, 'SPRING-26', 'one@x.com') as r`, [KEY, V1]);
    expect(repeat.rows[0].r).toBe(true);
    const codes = await as<{ c: { code: string; uses: number }[] }>(alice, `select public.admin_codes($1) as c`, [KEY]);
    expect(codes.rows[0].c[0]).toMatchObject({ code: "SPRING-26", uses: 1 });
    await as(alice, `select public.admin_save_code($1, 'OPEN', null, 50, null)`, [KEY]);
    expect((await as<{ r: boolean }>(alice, `select public.admin_save_code($1, 'open', null, 5, null) as r`, [KEY])).rows[0].r).toBe(false);
    await as(alice, `select public.admin_code_active($1, 'open', false)`, [KEY]);
    expect((await as<{ r: boolean }>(anon, `select public.redeem_invite_code($1, $2, 'OPEN', 'z@x.com') as r`, [KEY, V2])).rows[0].r).toBe(false);
    for (let i = 0; i < 9; i++) await as(anon, `select public.redeem_invite_code($1, $2, 'GUESS', 'z@x.com')`, [KEY, V2]);
    await expect(as(anon, `select public.redeem_invite_code($1, $2, 'GUESS', 'z@x.com')`, [KEY, V2])).rejects.toThrow(/cc_code_limit/);
  });

  it("makes someone a tester only on an admin's say-so", async () => {
    expect((await as<{ s: string }>(bob, `select public.my_tester_request() as s`)).rows[0].s).toBe("none");
    expect((await as<{ s: string }>(bob, `select public.request_tester('I post every day') as s`)).rows[0].s).toBe("waiting");
    await expect(as(anon, `select public.request_tester()`)).rejects.toThrow(/permission denied/);
    await expect(as(bob, `select public.admin_set_tester($1, $2, true)`, [KEY, BOB])).rejects.toThrow(/cc_not_admin/);
    const asks = await as<{ t: { email: string; note: string; status: string }[] }>(alice, `select public.admin_tester_requests($1) as t`, [KEY]);
    expect(asks.rows[0].t[0]).toMatchObject({ email: "bob@example.com", note: "I post every day", status: "waiting" });
    await as(alice, `select public.admin_set_tester($1, $2, true)`, [KEY, BOB]);
    expect((await as<{ p: { source: string } }>(bob, `select public.my_plan() as p`)).rows[0].p.source).toBe("tester");
    expect((await as<{ s: string }>(bob, `select public.my_tester_request() as s`)).rows[0].s).toBe("approved");
    await as(alice, `select public.admin_set_tester($1, $2, false)`, [KEY, BOB]);
    expect((await as<{ p: { source: string } }>(bob, `select public.my_plan() as p`)).rows[0].p.source).not.toBe("tester");
  });
});

describe("security alerts", () => {
  const KEY = "test-demo-key";
  const CAROL = "cccccccc-cccc-4ccc-8ccc-cccccccccccc";

  beforeEach(async () => {
    await db.query(`update public.public_limits set key_hash = encode(sha256(convert_to($1, 'UTF8')), 'hex')`, [KEY]);
    await db.exec(`delete from public.admins; delete from public.tester_requests;`);
    await db.query(`select public.make_admin('alice@example.com')`);
    await db.exec(`delete from public.audit_log;`);
  });

  const log = async () =>
    (await db.query<{ what: string; actor: string; alert: boolean; subject_email: string | null; detail: Record<string, unknown> }>(
      `select what, actor, alert, subject_email, detail from public.audit_log order by id`,
    )).rows;

  it("writes down a change the founder made on the board, without an alert", async () => {
    await as(alice, `select public.admin_set_tester($1, $2, true)`, [KEY, BOB]);
    const rows = await log();
    expect(rows).toContainEqual(expect.objectContaining({ what: "granted_plan", actor: "founder", alert: false, subject_email: "bob@example.com" }));
    await as(alice, `select public.admin_set_tester($1, $2, false)`, [KEY, BOB]);
  });

  it("alerts on changes made straight in the database, to plans, accounts, sign-in methods and allowances", async () => {
    await db.query(`insert into public.subscriptions (user_id) values ($1) on conflict do nothing`, [BOB]);
    await db.exec(`delete from public.audit_log`);
    await db.query(`update public.subscriptions set granted_plan = 'studio' where user_id = $1`, [BOB]);
    await db.query(`update public.subscriptions set trial_ends_at = now() + interval '90 days' where user_id = $1`, [BOB]);
    await db.query(`update auth.users set email = 'bob2@example.com' where id = $1`, [BOB]);
    await db.query(`update auth.users set email = 'bob@example.com', last_sign_in_at = now() where id = $1`, [BOB]);
    await db.query(`insert into auth.identities (user_id, provider) values ($1, 'google')`, [BOB]);
    await db.query(`update public.plan_limits set ai_calls_per_day = ai_calls_per_day + 1 where plan = 'free'`);
    await db.query(`update public.subscriptions set granted_plan = null where user_id = $1`, [BOB]);
    const rows = await log();
    expect(rows.map((r) => r.what)).toEqual(["granted_plan", "trial_end", "email", "email", "sign_in_added", "allowance", "granted_plan"]);
    expect(rows.every((r) => r.alert && r.actor === "dashboard")).toBe(true);
    expect(rows[2].detail).toEqual({ from: "bob@example.com", to: "bob2@example.com" });
    await db.query(`update public.plan_limits set ai_calls_per_day = ai_calls_per_day - 1 where plan = 'free'`);
    await db.exec(`delete from auth.identities`);
  });

  it("says who a removed account was, once", async () => {
    await db.query(`insert into auth.users (id, email) values ($1, 'carol@example.com')`, [CAROL]);
    await db.query(`insert into public.subscriptions (user_id, granted_plan) values ($1, 'creator')`, [CAROL]);
    await db.exec(`delete from public.audit_log`);
    await db.query(`delete from auth.users where id = $1`, [CAROL]);
    expect(await log()).toEqual([expect.objectContaining({ what: "account_removed", subject_email: "carol@example.com", alert: true })]);
  });

  it("skips what people do to their own account", async () => {
    await as(bob, `select public.request_tester('hi')`);
    await as(bob, `select public.my_plan()`);
    expect(await log()).toEqual([]);
  });

  it("hands each alert to the server once, with the admins' devices, and only admins read the log", async () => {
    await db.query(`insert into public.push_subscriptions (endpoint, user_id, p256dh, auth) values ('https://push.example/a', $1, 'k', 'a') on conflict do nothing`, [ALICE]);
    await db.query(`update auth.users set email = 'bob@example.com' where id = $1`, [BOB]);
    await db.query(`insert into auth.identities (user_id, provider) values ($1, 'apple')`, [BOB]);
    await expect(as(anon, `select public.claim_audit_alerts('wrong')`)).rejects.toThrow(/cc_public_key/);
    await expect(as(anon, `select * from public.audit_log`)).rejects.toThrow(/permission denied/);
    const first = await as<{ c: { alerts: { what: string }[]; devices: { endpoint: string }[] } }>(anon, `select public.claim_audit_alerts($1) as c`, [KEY]);
    expect(first.rows[0].c.alerts.map((a) => a.what)).toEqual(["sign_in_added"]);
    expect(first.rows[0].c.devices).toEqual([expect.objectContaining({ endpoint: "https://push.example/a" })]);
    const again = await as<{ c: { alerts: unknown[] } }>(anon, `select public.claim_audit_alerts($1) as c`, [KEY]);
    expect(again.rows[0].c.alerts).toEqual([]);

    await expect(as(bob, `select public.admin_audit($1)`, [KEY])).rejects.toThrow(/cc_not_admin/);
    const read = await as<{ a: { unseen: number; items: { what: string }[] } }>(alice, `select public.admin_audit($1) as a`, [KEY]);
    expect(read.rows[0].a.unseen).toBe(1);
    await as(alice, `select public.admin_audit_seen($1)`, [KEY]);
    expect((await as<{ a: { unseen: number } }>(alice, `select public.admin_audit($1) as a`, [KEY])).rows[0].a.unseen).toBe(0);
    await db.exec(`delete from auth.identities; delete from public.push_subscriptions;`);
  });
});
