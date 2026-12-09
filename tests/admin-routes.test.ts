import { afterEach, describe, expect, it, vi } from "vitest";

/**
 * Who can open the admin board's routes. Hosted, only the founder's
 * account gets past the app's own check (the database checks again, see
 * supabase-rls.test.ts). Locally the board is a labeled sample.
 */

const signedIn = vi.hoisted(() => ({ user: { id: "u1", email: "tester@example.com" } as { id: string; email: string } | null }));

vi.mock("next/server", async (importOriginal) => ({
  ...(await importOriginal<typeof import("next/server")>()),
  connection: async () => {},
}));

vi.mock("@/lib/auth", async (importOriginal) => {
  const real = await importOriginal<typeof import("@/lib/auth")>();
  return {
    ...real,
    currentUser: vi.fn(async () => signedIn.user),
    signedInStorage: vi.fn(async () => {
      if (!signedIn.user) throw real.signInRequired();
      return {} as never;
    }),
  };
});

const board = await import("@/app/api/admin/board/route");
const feedback = await import("@/app/api/admin/feedback/route");
const revenue = await import("@/app/api/admin/revenue/route");
const invites = await import("@/app/api/admin/invites/route");
const security = await import("@/app/api/admin/security/route");
const alerts = await import("@/app/api/admin/alerts/route");
const setup = await import("@/app/api/admin/setup/route");

const get = (path: string) => new Request(`http://localhost${path}`);
const post = (path: string, body: unknown) =>
  new Request(`http://localhost${path}`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });

afterEach(() => vi.unstubAllEnvs());

describe("admin routes", () => {
  it("refuse a signed-in account that isn't the founder", async () => {
    vi.stubEnv("CC_STORAGE", "supabase");
    vi.stubEnv("CC_FOUNDER_EMAIL", "founder@example.com");
    signedIn.user = { id: "u1", email: "tester@example.com" };
    for (const response of [await board.GET(get("/api/admin/board")), await feedback.GET(get("/api/admin/feedback")), await feedback.POST(post("/api/admin/feedback", { id: 1 })), await revenue.GET(get("/api/admin/revenue")), await invites.GET(get("/api/admin/invites")), await invites.POST(post("/api/admin/invites", { action: "approve", email: "x@y.com" })), await security.GET(get("/api/admin/security")), await security.POST(post("/api/admin/security", { seen: true })), await setup.GET(get("/api/admin/setup"))]) {
      expect(response.status).toBe(403);
      expect((await response.json()).error.code).toBe("FOUNDER_ONLY");
    }
  });

  it("refuse everyone when no founder email is set", async () => {
    vi.stubEnv("CC_STORAGE", "supabase");
    signedIn.user = { id: "u1", email: "founder@example.com" };
    expect((await board.GET(get("/api/admin/board"))).status).toBe(403);
  });

  it("show a labeled sample on a computer with no accounts, where marking a note done works", async () => {
    const response = await board.GET(get("/api/admin/board?days=7"));
    const { board: b } = await response.json();
    expect(b.sample).toBe(true);
    expect(b.days).toBe(7);
    const before = await (await feedback.GET(get("/api/admin/feedback"))).json();
    expect(before.sample).toBe(true);
    await feedback.POST(post("/api/admin/feedback", { id: before.items[0].id, done: true }));
    const after = await (await feedback.GET(get("/api/admin/feedback"))).json();
    expect(after.open).toBe(before.open - 1);
    expect((await feedback.POST(post("/api/admin/feedback", { id: "x" }))).status).toBe(400);
  });

  it("show sample revenue on a computer without Stripe", async () => {
    vi.stubEnv("STRIPE_SECRET_KEY", "");
    const { revenue: r } = await (await revenue.GET(get("/api/admin/revenue?days=28"))).json();
    expect(r.mode).toBe("sample");
    expect(r.subscriptions.mrr).toBeGreaterThan(0);
  });

  it("let the founder approve, make codes and testers in the local sample", async () => {
    const before = await (await invites.GET(get("/api/admin/invites"))).json();
    expect(before.sample).toBe(true);
    const first = before.requests[0].email;
    expect((await invites.POST(post("/api/admin/invites", { action: "approve", email: first }))).status).toBe(200);
    const after = await (await invites.GET(get("/api/admin/invites"))).json();
    expect(after.waiting).toBe(before.waiting - 1);
    expect(after.decided.find((r: { email: string }) => r.email === first).status).toBe("approved");

    const made = await (await invites.POST(post("/api/admin/invites", { action: "code", label: "Workshop", maxUses: 5, expiresInDays: 30 }))).json();
    expect(made.code).toMatch(/^CC-[A-Z2-9]{4}-[A-Z2-9]{4}$/);
    const again = await invites.POST(post("/api/admin/invites", { action: "code", code: made.code, maxUses: 5 }));
    expect(again.status).toBe(400);
    expect((await invites.POST(post("/api/admin/invites", { action: "code", maxUses: 0 }))).status).toBe(400);

    expect((await invites.POST(post("/api/admin/invites", { action: "tester", userId: "sample-4", on: true }))).status).toBe(200);
    const { board: b } = await (await board.GET(get("/api/admin/board"))).json();
    expect(b.people.find((p: { id: string }) => p.id === "sample-4").plan.kind).toBe("tester");
    expect((await invites.POST(post("/api/admin/invites", { action: "tester", userId: "not-an-id", on: true }))).status).toBe(400);
    expect((await invites.POST(post("/api/admin/invites", { action: "explode" }))).status).toBe(400);
  });

  it("show sample security alerts, and mark them looked at", async () => {
    const before = await (await security.GET(get("/api/admin/security?alerts=1"))).json();
    expect(before.sample).toBe(true);
    expect(before.unseen).toBeGreaterThan(0);
    expect(before.items.every((e: { alert: boolean }) => e.alert)).toBe(true);
    await security.POST(post("/api/admin/security", { seen: true }));
    expect((await (await security.GET(get("/api/admin/security"))).json()).unseen).toBe(0);
  });

  it("send alerts only for a caller with the job's secret", async () => {
    vi.stubEnv("CC_STORAGE", "supabase");
    vi.stubEnv("CC_CRON_SECRET", "s3cret");
    expect((await alerts.POST(post("/api/admin/alerts", {}))).status).toBe(401);
    const wrong = new Request("http://localhost/api/admin/alerts", { method: "POST", headers: { authorization: "Bearer nope" } });
    expect((await alerts.POST(wrong)).status).toBe(401);
  });

  it("let in Vercel's own cron, which sends CRON_SECRET, as well as the older CC_CRON_SECRET", async () => {
    const { cronAllowed } = await import("@/lib/cronSecret");
    const call = (secret: string) => new Request("http://localhost/api/publish/run", { headers: { authorization: `Bearer ${secret}` } });
    vi.stubEnv("CC_STORAGE", "supabase");
    vi.stubEnv("CRON_SECRET", "vercel-one");
    expect(cronAllowed(call("vercel-one"))).toBe(true);
    expect(cronAllowed(call("old-one"))).toBe(false);
    vi.stubEnv("CC_CRON_SECRET", "old-one");
    expect(cronAllowed(call("old-one"))).toBe(true);
    expect(cronAllowed(call("nope"))).toBe(false);
    expect(cronAllowed(new Request("http://localhost/api/publish/run"))).toBe(false);
  });
});
