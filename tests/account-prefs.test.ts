import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { POST as startRoute, PUT as finishRoute, DELETE as forgetRoute } from "@/app/api/site/capture/route";
import { getCaptureDoc } from "@/lib/siteCapture";
import { GET as getPart } from "@/app/api/site/capture/[part]/route";
import { PUT as localUpload } from "@/app/api/uploads/local/route";
import { getPrefs, prefsOwner, savePrefs } from "@/lib/prefs";
import { useTempDataDir } from "./helpers";

const BASE = "http://localhost:3000";
const headers = { host: "localhost:3000" };
const json = (method: string, body?: unknown) =>
  new Request(`${BASE}/api/x`, {
    method,
    headers: { ...headers, "content-type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });

describe("settings in the account", () => {
  useTempDataDir();

  it("keeps the newest copy, and hands back the account's when a browser sends older ones", async () => {
    expect(await getPrefs()).toBeNull();
    const first = await savePrefs({ at: "2026-12-05T10:00:00.000Z", values: { "cc-look": '{"you":"#ff0000"}', "cc-theme": null } });
    expect(first.saved).toBe(true);
    const stale = await savePrefs({ at: "2026-12-05T09:00:00.000Z", values: { "cc-look": '{"you":"#00ff00"}' } });
    expect(stale).toEqual({ saved: false, prefs: first.prefs });
    const newer = await savePrefs({ at: "2026-12-05T11:00:00.000Z", values: { "cc-companion": "calm" } });
    expect(newer.saved).toBe(true);
    expect(await getPrefs()).toEqual({ at: "2026-12-05T11:00:00.000Z", values: { "cc-companion": "calm" } });
  });

  it("takes only known settings, as text, within size", async () => {
    await expect(savePrefs({ at: "2026-12-05T10:00:00Z", values: { "cc-debug": "1" } })).rejects.toMatchObject({ status: 400 });
    await expect(savePrefs({ at: "2026-12-05T10:00:00Z", values: { "cc-look": { you: 1 } } })).rejects.toMatchObject({ status: 400 });
    await expect(savePrefs({ at: "nope", values: {} })).rejects.toMatchObject({ status: 400 });
    await expect(savePrefs({ at: "2026-12-05T10:00:00Z", values: { "cc-profile": "x".repeat(500 * 1024) } })).rejects.toMatchObject({ status: 400 });
  });

  it("names this computer's account 'local'", () => {
    expect(prefsOwner()).toBe("local");
  });
});

describe("website capture in the account", () => {
  useTempDataDir();

  const png = (n: number) => Buffer.from([0x89, 0x50, 0x4e, 0x47, n]);

  async function keep(at: string, tiles: number) {
    const parts = [{ name: "head", type: "image/png", size: 5 }];
    for (let i = 0; i < tiles; i++) parts.push({ name: `full-${i}`, type: "image/png", size: 5 });
    const started = await startRoute(json("POST", { at, parts }));
    expect(started.status).toBe(200);
    const { targets } = (await started.json()) as { targets: Record<string, { url: string; headers: Record<string, string> }> };
    for (const [i, p] of parts.entries()) {
      const t = targets[p.name];
      const put = await localUpload(new Request(new URL(t.url, BASE), { method: "PUT", headers: { ...headers, ...t.headers }, body: new Uint8Array(png(i)) }));
      expect(put.status).toBe(200);
    }
    return finishRoute(json("PUT", { at, measure: { kind: "screenshot" }, fonts: null, parts: parts.map(({ name, type }) => ({ name, type })) }));
  }

  it("keeps one capture, serves its images, and replaces it with the next", async () => {
    expect((await keep("2026-12-05T10:00:00.000Z", 2)).status).toBe(200);
    expect((await getCaptureDoc())?.parts).toHaveLength(3);
    const tile = await getPart(json("GET"), { params: Promise.resolve({ part: "full-1" }) });
    expect(Buffer.from(await tile.arrayBuffer())).toEqual(png(2));

    expect((await keep("2026-12-05T11:00:00.000Z", 1)).status).toBe(200);
    // The old capture's second tile is gone with it.
    expect((await getPart(json("GET"), { params: Promise.resolve({ part: "full-1" }) })).status).toBe(404);

    await forgetRoute(json("DELETE"));
    expect(await getCaptureDoc()).toBeNull();
  });

  it("refuses unknown parts, a capture without its top, and one whose images never arrived", async () => {
    expect((await startRoute(json("POST", { at: "2026-12-05T10:00:00Z", parts: [{ name: "../x", type: "image/png", size: 1 }] }))).status).toBe(400);
    expect((await startRoute(json("POST", { at: "2026-12-05T10:00:00Z", parts: [{ name: "foot", type: "image/png", size: 1 }] }))).status).toBe(400);
    expect((await startRoute(json("POST", { at: "2026-12-05T10:00:00Z", parts: [{ name: "head", type: "text/html", size: 1 }] }))).status).toBe(400);
    const res = await finishRoute(json("PUT", { at: "2026-12-05T10:00:00Z", measure: {}, parts: [{ name: "head", type: "image/png" }] }));
    expect(res.status).toBe(400);
  });
});

/* The browser side: a pretend localStorage, window and server. */

class MemoryLocalStorage {
  map = new Map<string, string>();
  getItem(k: string) { return this.map.get(k) ?? null; }
  setItem(k: string, v: string) { this.map.set(k, String(v)); }
  removeItem(k: string) { this.map.delete(k); }
}

describe("bringing a browser into step with the account", () => {
  let server: { prefs: { at: string; values: Record<string, string | null> } | null; owner: string };
  let ls: MemoryLocalStorage;
  let puts: unknown[];

  beforeEach(() => {
    vi.resetModules();
    ls = new MemoryLocalStorage();
    puts = [];
    server = { prefs: null, owner: "alice" };
    const target = new EventTarget();
    vi.stubGlobal("localStorage", ls);
    vi.stubGlobal("window", Object.assign(target, { localStorage: ls }));
    vi.stubGlobal("StorageEvent", class extends Event { key: string; constructor(t: string, i: { key: string }) { super(t); this.key = i.key; } });
    vi.stubGlobal("fetch", async (_url: string, init?: RequestInit) => {
      if (init?.method === "PUT") {
        const body = JSON.parse(String(init.body)) as { at: string; values: Record<string, string | null> };
        puts.push(body);
        server.prefs = body;
        return new Response(JSON.stringify({ saved: true, prefs: body, owner: server.owner }));
      }
      return new Response(JSON.stringify({ prefs: server.prefs, owner: server.owner }));
    });
  });
  afterEach(() => vi.unstubAllGlobals());

  it("sends this browser's settings up the first time", async () => {
    ls.setItem("cc-look", '{"you":"#ff0000"}');
    const { syncPrefs } = await import("@/lib/prefsSync");
    expect(await syncPrefs()).toBe(true);
    expect(server.prefs?.values["cc-look"]).toBe('{"you":"#ff0000"}');
  });

  it("takes the account's when they're newer, and tells the page", async () => {
    ls.setItem("cc-look", "old");
    ls.setItem("cc-prefs-at", "2026-12-05T09:00:00.000Z");
    ls.setItem("cc-prefs-owner", "alice");
    server.prefs = { at: "2026-12-05T10:00:00.000Z", values: { "cc-look": "new", "cc-theme": null } };
    const { syncPrefs, onPrefsTaken } = await import("@/lib/prefsSync");
    const taken = vi.fn();
    onPrefsTaken(taken);
    await syncPrefs();
    expect(ls.getItem("cc-look")).toBe("new");
    expect(taken).toHaveBeenCalled();
    expect(puts).toHaveLength(0);
  });

  it("never carries someone else's name, photo or site into another account", async () => {
    ls.setItem("cc-profile", '{"name":"Bob"}');
    ls.setItem("cc-site", '{"site":{"host":"bob.com"}}');
    ls.setItem("cc-look", "bobs-colors");
    ls.setItem("cc-prefs-owner", "bob");
    ls.setItem("cc-prefs-at", "2026-12-05T12:00:00.000Z");
    const { syncPrefs } = await import("@/lib/prefsSync");
    await syncPrefs();
    expect(server.prefs?.values["cc-profile"]).toBeNull();
    expect(server.prefs?.values["cc-site"]).toBeNull();
    expect(ls.getItem("cc-profile")).toBeNull();
  });

  it("when someone else's account already has settings, takes those even if this browser's are newer", async () => {
    ls.setItem("cc-profile", '{"name":"Bob"}');
    ls.setItem("cc-prefs-owner", "bob");
    ls.setItem("cc-prefs-at", "2026-12-05T12:00:00.000Z");
    server.prefs = { at: "2026-12-01T00:00:00.000Z", values: { "cc-profile": '{"name":"Alice"}' } };
    const { syncPrefs } = await import("@/lib/prefsSync");
    await syncPrefs();
    expect(ls.getItem("cc-profile")).toBe('{"name":"Alice"}');
    expect(puts).toHaveLength(0);
  });
});
