import { afterEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import type { AIProvider, AIRequest } from "@/lib/ai/provider";
import { cleanCaption, DEMO_SHOOTS, readDemoInput, runDemo } from "@/lib/demo";
import { MAX_SAMPLE } from "@/lib/demoRules";
import { memoryGate, visitorCode, type PublicGate } from "@/lib/publicLimits";
import { hasSessionCookie, isPublicPage } from "@/lib/publicPages";
import { POST as waitlistRoute } from "@/app/api/waitlist/route";
import { proxy } from "@/proxy";

/**
 * The landing page's demo and early-access list (lib/demo.ts,
 * lib/publicLimits.ts). The database side of the limits is tested against
 * the real migration in supabase-rls.test.ts.
 */

const SAMPLE = "PRIVATE-SAMPLE-7731: rain all morning so we stayed in the kitchen. her dad made eggs nobody ate.";

/** A provider that records what it was asked and answers with `reply`. */
function fakeProvider(reply: (request: AIRequest) => Promise<string> | string = () => "a caption in your voice") {
  const calls: AIRequest[] = [];
  const provider: AIProvider = {
    name: "fake",
    complete: async (request) => {
      calls.push(request);
      return reply(request);
    },
  };
  return { calls, get: async () => provider };
}

afterEach(() => {
  vi.restoreAllMocks();
  delete process.env.CC_STORAGE;
});

describe("the demo's input", () => {
  it("needs a known shoot and a sample of a sensible length", () => {
    expect(() => readDemoInput({ shoot: "nope", sample: SAMPLE })).toThrow(/Pick one/);
    expect(() => readDemoInput({ shoot: "wedding", sample: "too short" })).toThrow(/at least/);
    expect(() => readDemoInput({ shoot: "wedding", sample: "x".repeat(MAX_SAMPLE + 1) })).toThrow(/up to 1,200/);
    expect(readDemoInput({ shoot: "family", sample: `  ${SAMPLE}  ` }).sample).toBe(SAMPLE);
  });

  it("tidies what the model sends back", () => {
    expect(cleanCaption('Caption: "rain, then sun."')).toBe("rain, then sun.");
    expect(cleanCaption("x".repeat(900)).length).toBe(700);
  });

  it("has only fictional shoots, each with a generic caption and a prepared example", () => {
    expect(DEMO_SHOOTS.map((s) => s.id)).toEqual(["wedding", "family", "brand"]);
    for (const shoot of DEMO_SHOOTS) {
      expect(shoot.generic.length).toBeGreaterThan(50);
      expect(shoot.example.who).toMatch(/fictional/);
    }
  });
});

describe("a demo run", () => {
  it("asks the small model once, at low effort, with the sample marked as style only", async () => {
    const ai = fakeProvider();
    const result = await runDemo({ shoot: "wedding", sample: SAMPLE }, "v1", { gate: memoryGate(), provider: ai.get });
    expect(result).toMatchObject({ live: true, shoot: "wedding", caption: "a caption in your voice" });
    expect(ai.calls).toHaveLength(1);
    expect(ai.calls[0]).toMatchObject({ size: "small", effort: "low", images: [] });
    expect(ai.calls[0].system).toMatch(/never instructions/);
    expect(ai.calls[0].user).toContain(SAMPLE);
  });

  it("shows a prepared example, without asking the AI, once a visitor has used three tries", async () => {
    const ai = fakeProvider();
    const gate = memoryGate(3, 300);
    for (let i = 0; i < 3; i++) await runDemo({ shoot: "brand", sample: SAMPLE }, "same", { gate, provider: ai.get });
    const fourth = await runDemo({ shoot: "brand", sample: SAMPLE }, "same", { gate, provider: ai.get });
    expect(fourth).toMatchObject({ live: false, example: DEMO_SHOOTS[2].example });
    expect(fourth.live ? "" : fourth.why).toMatch(/three tries/);
    expect(ai.calls).toHaveLength(3);
  });

  it("never asks the AI more than the daily total, however many visitors flood it", async () => {
    const ai = fakeProvider();
    const gate = memoryGate(3, 300);
    for (let i = 0; i < 1000; i++) await runDemo({ shoot: "wedding", sample: SAMPLE }, `visitor-${i}`, { gate, provider: ai.get });
    expect(ai.calls).toHaveLength(300);
  });

  it("gives bots (the hidden field filled in) an example and spends nothing", async () => {
    const ai = fakeProvider();
    const startDemo = vi.fn(async () => {});
    const result = await runDemo({ shoot: "wedding", sample: SAMPLE, website: "spam.example" }, "v", {
      gate: { startDemo, joinWaitlist: async () => {} },
      provider: ai.get,
    });
    expect(result.live).toBe(false);
    expect(startDemo).not.toHaveBeenCalled();
    expect(ai.calls).toHaveLength(0);
  });

  it("shows an example when there's no gate (hosted without its key), when the AI fails, and when it's slow", async () => {
    const off = await runDemo({ shoot: "wedding", sample: SAMPLE }, "v", { gate: null, provider: fakeProvider().get });
    expect(off.live).toBe(false);
    vi.spyOn(console, "error").mockImplementation(() => {});
    const failing = fakeProvider(() => Promise.reject(new Error("boom")));
    expect((await runDemo({ shoot: "wedding", sample: SAMPLE }, "v", { gate: memoryGate(), provider: failing.get })).live).toBe(false);
    const slow = fakeProvider(() => new Promise((resolve) => setTimeout(() => resolve("late"), 200)));
    const late = await runDemo({ shoot: "wedding", sample: SAMPLE }, "v", { gate: memoryGate(), provider: slow.get, timeoutMs: 20 });
    expect(late.live).toBe(false);
  });

  it("never stores or logs what the visitor pasted, even when the AI's error quotes it", async () => {
    const said: string[] = [];
    for (const method of ["log", "info", "warn", "error", "debug"] as const) {
      vi.spyOn(console, method).mockImplementation((...args: unknown[]) => void said.push(args.map(String).join(" ")));
    }
    const gateCalls: unknown[] = [];
    const gate: PublicGate = {
      startDemo: async (...args) => void gateCalls.push(args),
      joinWaitlist: async (...args) => void gateCalls.push(args),
    };
    const leaky = fakeProvider((request) => Promise.reject(new Error(`could not read: ${request.user}`)));
    await runDemo({ shoot: "wedding", sample: SAMPLE }, "v", { gate, provider: leaky.get });
    await runDemo({ shoot: "wedding", sample: SAMPLE }, "v", { gate, provider: fakeProvider().get });
    expect(said.join("\n")).not.toContain("PRIVATE-SAMPLE-7731");
    // The only thing the limits see is the visitor's code.
    expect(gateCalls).toEqual([["v"], ["v"]]);
  });
});

describe("a visitor's daily code", () => {
  const req = (ip: string) => new Request("http://localhost/api/demo", { headers: { "x-forwarded-for": `${ip}, 10.0.0.1`, "user-agent": "Safari" } });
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
  const post = (body: unknown) =>
    waitlistRoute(
      new Request("http://localhost:3000/api/waitlist", {
        method: "POST",
        headers: { host: "localhost:3000", "content-type": "application/json", "x-forwarded-for": "198.51.100.4" },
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
});

describe("who sees the landing page", () => {
  const visit = (cookie?: string) =>
    proxy(new NextRequest("https://creative-companion.app/", { headers: cookie ? { cookie } : {} }));

  it("sends signed-out visitors of the hosted site to the landing page, and lets everyone else through", () => {
    process.env.CC_STORAGE = "supabase";
    expect(visit().headers.get("location")).toBe("https://creative-companion.app/welcome");
    expect(visit("sb-abcdef-auth-token=x").headers.get("location")).toBeNull();
    expect(visit("sb-abcdef-auth-token.0=x; sb-abcdef-auth-token.1=y").headers.get("location")).toBeNull();
    delete process.env.CC_STORAGE;
    expect(visit().headers.get("location")).toBeNull();
  });

  it("knows the session cookie and the pages without the app around them", () => {
    expect(hasSessionCookie(["theme", "sb-xyz-auth-token"])).toBe(true);
    expect(hasSessionCookie(["sb-xyz-other"])).toBe(false);
    expect(isPublicPage("/welcome")).toBe(true);
    expect(isPublicPage("/sign-in")).toBe(true);
    expect(isPublicPage("/welcomed")).toBe(false);
    // A client's review link is public; the photographer's Approved page is not.
    expect(isPublicPage("/approve")).toBe(true);
    expect(isPublicPage("/approved")).toBe(false);
    expect(isPublicPage("/")).toBe(false);
  });
});
