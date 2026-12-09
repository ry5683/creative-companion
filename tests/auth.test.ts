import { readFileSync, readdirSync, statSync } from "node:fs";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Storage } from "@/lib/storage";

/**
 * Sign-in for the hosted version. The Supabase session itself is mocked
 * here (tests/live-supabase.test.ts and the live run in the release notes
 * cover the real thing); these tests check that the app refuses signed-out
 * requests on the server, gives each signed-in user only their own data,
 * and that no route can skip the check.
 */

const session = vi.hoisted(() => ({ storage: null as Storage | null }));

// connection() only works inside a real Next.js request; it just marks the route as dynamic.
vi.mock("next/server", async (importOriginal) => ({
  ...(await importOriginal<typeof import("next/server")>()),
  connection: async () => {},
}));

vi.mock("@/lib/auth", async (importOriginal) => {
  const real = await importOriginal<typeof import("@/lib/auth")>();
  return {
    ...real,
    signedInStorage: vi.fn(async () => {
      if (!session.storage) throw real.signInRequired();
      return session.storage;
    }),
  };
});

// Plans are read from the database, which these tests don't have (tests/supabase-rls.test.ts covers them).
vi.mock("@/lib/billing/plan", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/billing/plan")>()),
  currentPlanId: async () => "studio",
  countNewShoot: async () => {},
}));

/** A whole user's storage in memory: enough to run the real routes against. */
class MemoryStorage implements Storage {
  docs = new Map<string, unknown>();
  blobs = new Map<string, Buffer>();
  async readJson<T>(key: string) {
    return (this.docs.has(key) ? structuredClone(this.docs.get(key)) : null) as T | null;
  }
  async writeJson(key: string, value: unknown) {
    this.docs.set(key, structuredClone(value));
  }
  async listJson<T>(prefix: string) {
    return [...this.docs.entries()]
      .filter(([k]) => k.startsWith(`${prefix}/`) && !k.slice(prefix.length + 1).includes("/"))
      .map(([, v]) => structuredClone(v) as T);
  }
  async readBlob(key: string) {
    return this.blobs.get(key) ?? null;
  }
  async writeBlob(key: string, bytes: Buffer) {
    this.blobs.set(key, bytes);
  }
  async remove(key: string) {
    this.docs.delete(key);
    this.blobs.delete(key);
  }
  async uploadTarget(key: string, mimeType: string) {
    return { url: `memory://${key}`, headers: { "Content-Type": mimeType } };
  }
  async blobSize(key: string) {
    return this.blobs.get(key)?.length ?? null;
  }
  async blobLink() {
    return null;
  }
  kits = new Set<string>();
  async removeKit(projectId: string) {
    this.kits.delete(projectId);
  }
  async removeAll(prefix: string) {
    for (const map of [this.docs, this.blobs] as Map<string, unknown>[]) {
      for (const k of [...map.keys()]) if (k === prefix || k.startsWith(`${prefix}/`)) map.delete(k);
    }
  }
}

const json = (method: string, body?: unknown) =>
  new Request("http://localhost:3000/api/x", {
    method,
    headers: { "content-type": "application/json", host: "localhost:3000" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });

const params = (id: string) => ({ params: Promise.resolve({ id }) });

describe("hosted API", () => {
  beforeEach(() => {
    process.env.CC_STORAGE = "supabase";
    session.storage = null;
  });
  afterEach(() => {
    delete process.env.CC_STORAGE;
  });

  it("refuses every signed-out request before the route runs", async () => {
    const { signedInStorage } = await import("@/lib/auth");
    vi.mocked(signedInStorage).mockClear();
    const { GET, POST } = await import("@/app/api/projects/route");
    const list = await GET(json("GET"));
    expect(list.status).toBe(401);
    expect(await list.json()).toEqual({ error: { code: "SIGN_IN_REQUIRED", message: "Please sign in to continue." } });
    expect((await POST(json("POST", { name: "Sneaky" }))).status).toBe(401);
    const status = await (await import("@/app/api/status/route")).GET(json("GET"));
    expect(status.status).toBe(401);
    // The session is checked in handle() for each request (storage refusing
    // signed-out access is only the second line of defence).
    expect(vi.mocked(signedInStorage)).toHaveBeenCalledTimes(3);
  });

  it("gives each signed-in user only their own projects", async () => {
    const { GET, POST } = await import("@/app/api/projects/route");
    const project = await import("@/app/api/projects/[id]/route");
    const alice = new MemoryStorage();
    const bob = new MemoryStorage();

    session.storage = alice;
    const created = (await (await POST(json("POST", { name: "Alice and Sam" }))).json()) as { project: { id: string } };
    const id = created.project.id;
    expect(alice.docs.has(`projects/${id}.json`)).toBe(true);

    session.storage = bob;
    expect(((await (await GET(json("GET"))).json()) as { projects: unknown[] }).projects).toEqual([]);
    expect((await project.GET(json("GET"), params(id))).status).toBe(404);
    expect((await project.DELETE(json("DELETE"), params(id))).status).toBe(404);
    expect(bob.docs.size).toBe(0);

    session.storage = alice;
    expect((await project.GET(json("GET"), params(id))).status).toBe(200);
  });

  it("still refuses requests from other websites, signed in or not", async () => {
    session.storage = new MemoryStorage();
    const { POST } = await import("@/app/api/projects/route");
    const request = new Request("http://localhost:3000/api/projects", {
      method: "POST",
      headers: { "content-type": "application/json", host: "localhost:3000", origin: "https://evil.example" },
      body: JSON.stringify({ name: "x" }),
    });
    expect((await POST(request)).status).toBe(403);
  });

  it("answers the sign-in form the same way for any valid address, and checks it", async () => {
    const { POST } = await import("@/app/api/auth/sign-in/route");
    const bad = await POST(json("POST", { email: "not an email" }));
    expect(bad.status).toBe(400);
  });

  it("asks for a real email and code before checking a sign-in code", async () => {
    const { POST } = await import("@/app/api/auth/verify-code/route");
    for (const body of [{ email: "a@b.co" }, { email: "a@b.co", code: "12ab56" }, { email: "nope", code: "123456" }, { email: "a@b.co", code: "123" }]) {
      expect((await POST(json("POST", body))).status).toBe(400);
    }
  });
});

describe("local version", () => {
  it("has no sign-in", async () => {
    delete process.env.CC_STORAGE;
    const me = await (await import("@/app/api/auth/me/route")).GET(json("GET"));
    expect(await me.json()).toEqual({ hosted: false, founder: true });
    expect((await (await import("@/app/api/auth/sign-in/route")).POST(json("POST", { email: "a@b.co" }))).status).toBe(404);
    const verify = (await import("@/app/api/auth/verify-code/route")).POST;
    expect((await verify(json("POST", { email: "a@b.co", code: "123456" }))).status).toBe(404);
  });
});

describe("helpers", () => {
  it("only follows links within this site after sign-in", async () => {
    const { safeNextPath } = await import("@/lib/auth");
    expect(safeNextPath("/projects/abc")).toBe("/projects/abc");
    for (const bad of [null, "", "https://evil.example", "//evil.example", "/\\evil.example", "projects", "/\t/evil.example", "/\n/evil.example", "/ /evil.example"]) {
      expect(safeNextPath(bad)).toBe("/");
    }
  });

  it("accepts real email addresses only", async () => {
    const { normalizeEmail } = await import("@/lib/auth");
    expect(normalizeEmail("  Ann@Studio.COM ")).toBe("ann@studio.com");
    for (const bad of ["", "ann", "ann@studio", "a b@c.de", 42, null, `${"a".repeat(250)}@b.co`]) {
      expect(normalizeEmail(bad)).toBeNull();
    }
  });
});

describe("no route can skip the check", () => {
  const root = path.resolve(import.meta.dirname, "../src");
  const files = (dir: string): string[] =>
    readdirSync(dir).flatMap((name) => {
      const full = path.join(dir, name);
      return statSync(full).isDirectory() ? files(full) : [full];
    });

  it("wraps every API route in handle(), and only sign-in and public-site routes run signed out", () => {
    const routes = files(path.join(root, "app/api")).filter((f) => f.endsWith("route.ts"));
    expect(routes.length).toBeGreaterThan(15);
    const signedOut: string[] = [];
    for (const file of routes) {
      const source = readFileSync(file, "utf8");
      const methods = [...source.matchAll(/export\s+(?:const|async function|function)\s+(GET|POST|PUT|PATCH|DELETE)\b(.*)/g)];
      expect(methods.length, file).toBeGreaterThan(0);
      for (const [, method, rest] of methods) {
        expect(rest.trim().startsWith("= handle("), `${path.relative(root, file)} ${method}`).toBe(true);
      }
      if (source.includes("signedOut: true")) signedOut.push(path.relative(root, file));
    }
    expect(signedOut.sort()).toEqual([
      // Asking for access and joining with an invite code (lib/joining.ts), each with its own per-visitor limits.
      "app/api/access/code/route.ts",
      "app/api/access/request/route.ts",
      // The database's call when a security alert is written, checked by CC_CRON_SECRET (lib/cronSecret.ts).
      "app/api/admin/alerts/route.ts",
      "app/api/auth/me/route.ts",
      // Sign in with a passkey: a challenge for the device, then its signed answer (lib/passkeyServer.ts).
      "app/api/auth/passkey/options/route.ts",
      "app/api/auth/passkey/verify/route.ts",
      "app/api/auth/sign-in/route.ts",
      "app/api/auth/sign-out/route.ts",
      // The code from the sign-in email, for the installed app, which may not share the browser's cookies.
      "app/api/auth/verify-code/route.ts",
      // Stripe's messages about subscriptions, checked by their signature (lib/billing/stripe.ts).
      "app/api/billing/webhook/route.ts",
      // The Lightroom plugin's sign-in: checking the emailed code or a connect code from Settings, renewing and ending its login.
      "app/api/plugin/redeem/route.ts",
      "app/api/plugin/refresh/route.ts",
      "app/api/plugin/sign-out/route.ts",
      "app/api/plugin/verify/route.ts",
      // The every-minute job that sends due posts, checked by CC_CRON_SECRET (docs/publishing.md).
      "app/api/publish/run/route.ts",
      // A client's answer on a review link, which needs the link's token (lib/reviewServer.ts).
      "app/api/review/route.ts",
      // Counts a landing page view (lib/analytics.ts), and its early-access list with its own limits (lib/publicLimits.ts).
      "app/api/site-visit/route.ts",
      "app/api/waitlist/route.ts",
    ]);
  });

  it("uses the secret key only for connect codes, letting invited people in, deleting your own account and App Review's sign-in, and keeps server modules out of the browser", () => {
    for (const file of files(root)) {
      const source = readFileSync(file, "utf8");
      // lib/connectServer.ts, for the plugin's sign-in without an email, lib/letIn.ts, to make the account of someone the founder let in,
      // lib/accountDeletion.ts, to delete the signed-in person's own account (only ever their own id),
      // and lib/reviewSignIn.ts, for App Review's one account while CC_REVIEW_EMAIL and CC_REVIEW_CODE are set.
      expect(source.includes("SUPABASE_SECRET_KEY"), file).toBe(
        ["lib/connectServer.ts", "lib/letIn.ts", "lib/accountDeletion.ts", "lib/reviewSignIn.ts"].includes(path.relative(root, file)),
      );
      if (source.startsWith('"use client"')) {
        expect(/@\/lib\/(auth|storage|supabaseStorage|http|store)["/]/.test(source), file).toBe(false);
      }
    }
  });
});
