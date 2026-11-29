import { beforeEach, describe, expect, it, vi } from "vitest";
import type { SupabaseClient } from "@supabase/supabase-js";

/**
 * Signing out after 2 hours without activity (lib/idle). The browser's
 * cookies are an in-memory map here; the page's warning is checked by hand
 * in the browser (see the PR).
 */

const jar = vi.hoisted(() => new Map<string, { value: string; options: Record<string, unknown> }>());

vi.mock("next/headers", () => ({
  cookies: async () => ({
    get: (name: string) => (jar.has(name) ? { name, value: jar.get(name)!.value } : undefined),
    getAll: () => [...jar.entries()].map(([name, { value }]) => ({ name, value })),
    set: (name: string, value: string, options: Record<string, unknown> = {}) => void jar.set(name, { value, options }),
    delete: (arg: string | { name: string }) => void jar.delete(typeof arg === "string" ? arg : arg.name),
  }),
}));

const { checkActivity, markActive, SESSION_COOKIE } = await import("@/lib/auth");
const { ACTIVITY_COOKIE, BACKGROUND_HEADER, IDLE_MS, REFRESH_MS, SERVER_IDLE_MS, isIdle, parseActiveAt } = await import("@/lib/idle");

const HOUR = 60 * 60 * 1000;
const NOW = Date.parse("2026-11-29T12:00:00Z");

function fakeSupabase() {
  const signOut = vi.fn(async () => ({ error: null }));
  return { client: { auth: { signOut } } as unknown as SupabaseClient, signOut };
}
const page = (background = false) =>
  new Request("http://localhost/api/projects", background ? { headers: { [BACKGROUND_HEADER]: "1" } } : undefined);
const activeAt = () => parseActiveAt(jar.get(ACTIVITY_COOKIE)?.value);

beforeEach(() => jar.clear());

describe("signing out after 2 hours without activity", () => {
  it("starts the clock for a session that has none yet, such as one from before this check", async () => {
    const { client } = fakeSupabase();
    await checkActivity(client, page(), NOW);
    expect(activeAt()).toBe(NOW);
    expect(jar.get(ACTIVITY_COOKIE)?.options).toMatchObject({ httpOnly: true, sameSite: "lax", path: "/" });
  });

  it("keeps a session that is in use, and notes the activity", async () => {
    const { client, signOut } = fakeSupabase();
    await markActive(NOW - HOUR);
    await checkActivity(client, page(), NOW);
    expect(activeAt()).toBe(NOW);
    expect(signOut).not.toHaveBeenCalled();
  });

  it("does not rewrite the cookie on every request", async () => {
    const { client } = fakeSupabase();
    await markActive(NOW - REFRESH_MS + 1000);
    await checkActivity(client, page(), NOW);
    expect(activeAt()).toBe(NOW - REFRESH_MS + 1000);
  });

  it("does not count the page's own background checks as activity", async () => {
    const { client } = fakeSupabase();
    await markActive(NOW - HOUR);
    await checkActivity(client, page(true), NOW);
    expect(activeAt()).toBe(NOW - HOUR);
  });

  it("signs out a session left alone too long, ends it with Supabase and says why", async () => {
    const { client, signOut } = fakeSupabase();
    await markActive(NOW - SERVER_IDLE_MS - 1000);
    await expect(checkActivity(client, page(), NOW)).rejects.toMatchObject({ status: 401, code: "SIGNED_OUT_IDLE" });
    expect(signOut).toHaveBeenCalledWith({ scope: "local" });
    expect(jar.has(ACTIVITY_COOKIE)).toBe(false);
  });

  it("refuses a background check on an idle session too", async () => {
    const { client } = fakeSupabase();
    await markActive(NOW - 3 * HOUR);
    await expect(checkActivity(client, page(true), NOW)).rejects.toMatchObject({ code: "SIGNED_OUT_IDLE" });
  });

  it("gives the page time to warn first: the server waits a little longer than 2 hours", () => {
    expect(IDLE_MS).toBe(2 * HOUR);
    expect(isIdle(NOW - IDLE_MS, NOW)).toBe(false);
    expect(isIdle(NOW - SERVER_IDLE_MS - 1, NOW)).toBe(true);
    expect(isIdle(null, NOW)).toBe(false);
  });

  it("ignores a cookie that is not a time", () => {
    expect(parseActiveAt("tomorrow")).toBeNull();
    expect(parseActiveAt("1")).toBeNull();
    expect(parseActiveAt(String(NOW))).toBe(NOW);
  });
});

describe("session cookies", () => {
  it("are out of reach of page scripts and not sent with other sites' requests", () => {
    expect(SESSION_COOKIE).toMatchObject({ httpOnly: true, sameSite: "lax", path: "/" });
  });
});
