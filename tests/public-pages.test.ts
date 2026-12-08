import { afterEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { hasSessionCookie, isLandingPage, isPublicPage } from "@/lib/publicPages";
import { memoryGate, visitorCode } from "@/lib/publicLimits";
import { POST as waitlistRoute } from "@/app/api/waitlist/route";
import { proxy } from "@/proxy";

/** Who sees the landing page (src/proxy.ts), which pages show none of the app around them, and the early-access list. */

afterEach(() => {
  vi.restoreAllMocks();
  delete process.env.CC_STORAGE;
});

describe("signed-out visitors", () => {
  const visit = (path: string, cookie?: string) =>
    proxy(new NextRequest(`https://creative-companion.app${path}`, { headers: cookie ? { cookie } : {} }));

  it("shows signed-out visitors of the hosted site the landing page, and sends signed-in people to the app", () => {
    process.env.CC_STORAGE = "supabase";
    expect(visit("/").headers.get("location")).toBe("https://creative-companion.app/welcome");
    expect(visit("/welcome").headers.get("location")).toBeNull();
    expect(visit("/", "sb-abcdef-auth-token=x").headers.get("location")).toBeNull();
    expect(visit("/", "sb-abcdef-auth-token.0=x; sb-abcdef-auth-token.1=y").headers.get("location")).toBeNull();
    expect(visit("/welcome", "sb-abcdef-auth-token=x").headers.get("location")).toBe("https://creative-companion.app/");
  });

  it("leaves local runs alone: the app at /, the landing page at /welcome", () => {
    expect(visit("/").headers.get("location")).toBeNull();
    expect(visit("/welcome").headers.get("location")).toBeNull();
  });

  it("knows the session cookie and the pages without the app around them", () => {
    expect(hasSessionCookie(["theme", "sb-xyz-auth-token"])).toBe(true);
    expect(hasSessionCookie(["sb-xyz-other"])).toBe(false);
    expect(isPublicPage("/sign-in")).toBe(true);
    expect(isPublicPage("/kit")).toBe(true);
    expect(isPublicPage("/welcome")).toBe(true);
    expect(isLandingPage("/welcome")).toBe(true);
    expect(isLandingPage("/welcomed")).toBe(false);
    expect(isLandingPage("/")).toBe(false);
    // A client's review link is public; the photographer's Approved page is not.
    expect(isPublicPage("/approve")).toBe(true);
    expect(isPublicPage("/approved")).toBe(false);
    expect(isPublicPage("/")).toBe(false);
  });
});

describe("a visitor's daily code", () => {
  const req = (ip: string) => new Request("http://localhost/api/waitlist", { headers: { "x-forwarded-for": `${ip}, 10.0.0.1`, "user-agent": "Safari" } });
  const day = new Date("2026-12-06T12:00:00Z");

  it("is the same all day for the same connection, different the next day, and never contains the address", () => {
    const code = visitorCode(req("203.0.113.9"), "k", day);
    expect(code).toMatch(/^[a-f0-9]{32}$/);
    expect(visitorCode(req("203.0.113.9"), "k", new Date("2026-12-06T23:59:00Z"))).toBe(code);
    expect(visitorCode(req("203.0.113.9"), "k", new Date("2026-12-07T00:01:00Z"))).not.toBe(code);
    expect(visitorCode(req("203.0.113.10"), "k", day)).not.toBe(code);
    expect(visitorCode(req("203.0.113.9"), "other key", day)).not.toBe(code);
    expect(code).not.toContain("203");
  });
});

describe("the early-access list", () => {
  const post = (body: unknown, ip = "198.51.100.4") =>
    waitlistRoute(
      new Request("http://localhost:3000/api/waitlist", {
        method: "POST",
        headers: { host: "localhost:3000", "content-type": "application/json", "x-forwarded-for": ip },
        body: JSON.stringify(body),
      }),
    );

  it("takes a valid email and refuses anything else", async () => {
    vi.spyOn(console, "info").mockImplementation(() => {});
    expect((await post({ email: "not an email" })).status).toBe(400);
    const ok = await post({ email: "Ana@Studio.com" });
    expect(ok.status).toBe(200);
    expect(await ok.json()).toEqual({ ok: true });
  });

  it("answers bots as usual but keeps nothing", async () => {
    const info = vi.spyOn(console, "info").mockImplementation(() => {});
    const response = await post({ email: "bot@spam.example", website: "x" });
    expect(response.status).toBe(200);
    expect(info).not.toHaveBeenCalled();
  });

  it("stops one visitor after five sign-ups a day", async () => {
    vi.spyOn(console, "info").mockImplementation(() => {});
    const gate = memoryGate(5);
    for (let i = 0; i < 5; i++) await gate.joinWaitlist("v", `a${i}@b.co`);
    await expect(gate.joinWaitlist("v", "a6@b.co")).rejects.toMatchObject({ status: 429 });
    await expect(gate.joinWaitlist("other", "a7@b.co")).resolves.toBeUndefined();
  });
});
