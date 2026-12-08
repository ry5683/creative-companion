import { afterEach, describe, expect, it, vi } from "vitest";

/**
 * The signed-out ways in (asking for access, invite codes) and the
 * invitation email. The database side is in supabase-rls.test.ts.
 */

vi.mock("next/server", async (importOriginal) => ({
  ...(await importOriginal<typeof import("next/server")>()),
  connection: async () => {},
}));

const askRoute = await import("@/app/api/access/request/route");
const codeRoute = await import("@/app/api/access/code/route");
const testerRoute = await import("@/app/api/tester-request/route");
const { inviteEmail } = await import("@/lib/letIn");
const { normalizeCode, codeState, cleanNote } = await import("@/lib/admin/invites");

const post = (path: string, body: unknown, from = "203.0.113.9") =>
  new Request(`http://localhost${path}`, {
    method: "POST",
    headers: { "content-type": "application/json", "x-forwarded-for": from, "user-agent": "test" },
    body: JSON.stringify(body),
  });

afterEach(() => vi.unstubAllEnvs());

describe("asking for access", () => {
  it("takes an email and a note, and limits each visitor to 5 a day", async () => {
    for (let i = 0; i < 5; i++) {
      const response = await askRoute.POST(post("/api/access/request", { email: `p${i}@studio.com`, note: "Weddings" }));
      expect(response.status).toBe(200);
    }
    const over = await askRoute.POST(post("/api/access/request", { email: "late@studio.com" }));
    expect(over.status).toBe(429);
    expect((await askRoute.POST(post("/api/access/request", { email: "nope" }, "198.51.100.1"))).status).toBe(400);
  });

  it("gives bots the usual reply and keeps nothing", async () => {
    const response = await askRoute.POST(post("/api/access/request", { email: "bot@spam.com", website: "http://spam" }, "198.51.100.2"));
    expect(response.status).toBe(200);
  });
});

describe("invite codes", () => {
  it("let a working code in and refuse a wrong one", async () => {
    const ok = await codeRoute.POST(post("/api/access/code", { code: "cc-sprg-26qx", email: "new@studio.com" }, "198.51.100.3"));
    expect(ok.status).toBe(200);
    expect((await ok.json()).message).toMatch(/You're in/);
    const wrong = await codeRoute.POST(post("/api/access/code", { code: "CC-NOPE-NOPE", email: "new@studio.com" }, "198.51.100.3"));
    expect(wrong.status).toBe(400);
    expect((await wrong.json()).error.code).toBe("CODE_WRONG");
    expect((await codeRoute.POST(post("/api/access/code", { code: "!", email: "new@studio.com" }, "198.51.100.3"))).status).toBe(400);
  });

  it("are read the way people type them", () => {
    expect(normalizeCode(" cc-ab12-cd34 ")).toBe("CC-AB12-CD34");
    expect(normalizeCode("spring 26")).toBe("SPRING-26");
    expect(normalizeCode("no")).toBeNull();
    expect(normalizeCode(42)).toBeNull();
    const base = { code: "X", label: null, maxUses: 2, uses: 0, expiresAt: null, active: true, createdAt: "" };
    expect(codeState(base)).toBe("working");
    expect(codeState({ ...base, uses: 2 })).toBe("used up");
    expect(codeState({ ...base, active: false })).toBe("off");
    expect(codeState({ ...base, expiresAt: "2020-01-01T00:00:00Z" })).toBe("expired");
    expect(cleanNote("   ")).toBeNull();
    expect(cleanNote("x".repeat(600))).toHaveLength(500);
  });
});

describe("the invitation email", () => {
  it("says they're in and links to sign-in with the email filled in", () => {
    const email = inviteEmail("june@studio.com", "https://creative-companion.app");
    expect(email.subject).toMatch(/You're in/);
    expect(email.text).toContain("https://creative-companion.app/sign-in?email=june%40studio.com");
    expect(email.html).toContain("https://creative-companion.app/sign-in?email=june%40studio.com");
    expect(email.html).toContain("Free plan");
  });

  it("escapes the address in the email", () => {
    expect(inviteEmail("<b>@x.com", "https://x.app").html).not.toContain("<b>@x.com");
  });
});

describe("tester requests", () => {
  it("start at none, and asking makes it waiting", async () => {
    const first = await (await testerRoute.GET(new Request("http://localhost/api/tester-request"))).json();
    expect(first.status).toBe("none");
    const asked = await (await testerRoute.POST(post("/api/tester-request", { note: "I post daily" }))).json();
    expect(asked.status).toBe("waiting");
  });
});
