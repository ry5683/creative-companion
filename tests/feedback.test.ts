import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/**
 * Testers' feedback and server error alerts, emailed to the founder through
 * Resend. Resend itself is replaced by a recording fetch here.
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

const { alertServerError, emailFounder, rateLimiter } = await import("@/lib/email");
const { feedbackPage } = await import("@/lib/feedback");
const { POST: sendFeedback } = await import("@/app/api/feedback/route");

type Sent = { url: string; headers: Record<string, string>; body: Record<string, unknown> };
let sent: Sent[] = [];
const recorder = (ok = true) =>
  vi.fn(async (url: string | URL | Request, init?: RequestInit) => {
    sent.push({ url: String(url), headers: init?.headers as Record<string, string>, body: JSON.parse(String(init?.body)) });
    return new Response("{}", { status: ok ? 200 : 500 });
  });

function configure() {
  vi.stubEnv("RESEND_API_KEY", "re_test_key");
  vi.stubEnv("CC_EMAIL_FROM", "Creative Companion <app@example.com>");
  vi.stubEnv("CC_FOUNDER_EMAIL", "founder@example.com");
}

const feedbackRequest = (body: unknown) =>
  new Request("http://localhost/api/feedback", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });

beforeEach(() => {
  sent = [];
  signedIn.user = { id: `u${Math.random()}`, email: "tester@example.com" };
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe("emailing the founder", () => {
  it("sends nothing until Resend is set up", async () => {
    const fetcher = recorder();
    expect(await emailFounder({ subject: "Hi", text: "x" }, fetcher)).toBe(false);
    expect(fetcher).not.toHaveBeenCalled();
  });

  it("sends a plain-text email to the founder only, with a one-line subject", async () => {
    configure();
    const fetcher = recorder();
    expect(await emailFounder({ subject: "Line one\r\nBcc: someone@else", text: "Body", replyTo: "t@example.com" }, fetcher)).toBe(true);
    expect(sent[0].url).toBe("https://api.resend.com/emails");
    expect(sent[0].headers.Authorization).toBe("Bearer re_test_key");
    expect(sent[0].body).toMatchObject({ to: ["founder@example.com"], text: "Body", reply_to: "t@example.com" });
    expect(sent[0].body.subject).toBe("Line one Bcc: someone@else");
  });

  it("never throws when Resend is down", async () => {
    configure();
    const failing = vi.fn(async () => {
      throw new TypeError("fetch failed");
    });
    expect(await emailFounder({ subject: "Hi", text: "x" }, failing)).toBe(false);
  });

  it("limits how often the same thing is sent", () => {
    const allow = rateLimiter(2, 1000);
    expect([allow("a", 0), allow("a", 10), allow("a", 20), allow("b", 20), allow("a", 1100)]).toEqual([true, true, false, true, true]);
  });
});

describe("server error alerts", () => {
  it("say which route and what kind of error, and only once an hour for the same one", async () => {
    configure();
    const fetcher = recorder();
    expect(await alertServerError("POST /api/projects/abc/generate", "TypeError", fetcher)).toBe(true);
    expect(await alertServerError("POST /api/projects/abc/generate", "TypeError", fetcher)).toBe(false);
    expect(sent).toHaveLength(1);
    expect(sent[0].body.subject).toContain("POST /api/projects/abc/generate");
    expect(String(sent[0].body.text)).toContain("failed with TypeError");
  });

  it("are sent from handle() for unexpected errors, without the error's text or the request", async () => {
    configure();
    vi.stubEnv("CC_STORAGE", "supabase");
    const fetcher = recorder();
    vi.stubGlobal("fetch", fetcher);
    const { handle } = await import("@/lib/http");
    const route = handle(async () => {
      throw new RangeError("Maya and Jordan's secret venue");
    });
    const reply = await route(
      new Request("http://localhost/api/projects/p1/revise", { method: "POST", body: "client notes here" }),
    );
    expect(reply.status).toBe(500);
    expect(sent).toHaveLength(1);
    const email = JSON.stringify(sent[0].body);
    expect(email).toContain("RangeError");
    expect(email).not.toContain("secret venue");
    expect(email).not.toContain("client notes");
  });
});

describe("the feedback route", () => {
  it("emails the note with who sent it and the page, never a link's private key", async () => {
    configure();
    vi.stubEnv("CC_STORAGE", "supabase");
    vi.stubGlobal("fetch", recorder());
    const reply = await sendFeedback(feedbackRequest({ message: "The caption copy button did nothing", page: "/kit?k=abc&t=secret" }));
    expect(reply.status).toBe(200);
    expect(sent).toHaveLength(1);
    expect(sent[0].body).toMatchObject({ subject: "Feedback from tester@example.com", reply_to: "tester@example.com" });
    expect(String(sent[0].body.text)).toContain("The caption copy button did nothing");
    expect(String(sent[0].body.text)).toContain("Page: /kit\n");
    expect(String(sent[0].body.text)).not.toContain("secret");
  });

  it("refuses an empty note, a very long one, and anyone signed out", async () => {
    configure();
    vi.stubEnv("CC_STORAGE", "supabase");
    vi.stubGlobal("fetch", recorder());
    expect((await sendFeedback(feedbackRequest({ message: "   " }))).status).toBe(400);
    expect((await sendFeedback(feedbackRequest({ message: "x".repeat(4001) }))).status).toBe(400);
    signedIn.user = null;
    expect((await sendFeedback(feedbackRequest({ message: "hi" }))).status).toBe(401);
    expect(sent).toHaveLength(0);
  });

  it("says so plainly when email isn't set up", async () => {
    vi.stubEnv("CC_STORAGE", "supabase");
    const reply = await sendFeedback(feedbackRequest({ message: "hi" }));
    expect(reply.status).toBe(503);
  });

  it("keeps only a plain path for the page", () => {
    expect(feedbackPage("/projects/abc?x=1#y")).toBe("/projects/abc");
    expect(feedbackPage("https://evil.example/")).toBe("(unknown page)");
    expect(feedbackPage("//evil.example")).toBe("(unknown page)");
    expect(feedbackPage("/a<script>")).toBe("/ascript");
  });
});
