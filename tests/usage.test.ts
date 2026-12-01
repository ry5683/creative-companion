import type { SupabaseClient } from "@supabase/supabase-js";
import { afterEach, describe, expect, it, vi } from "vitest";
import { AppError } from "@/lib/errors";
import { handle, readJson } from "@/lib/http";
import { runWithStorage } from "@/lib/storage";
import { SupabaseStorage } from "@/lib/supabaseStorage";
import { SupabaseLedger, metered, type UsageLedger } from "@/lib/usage";

// The real Anthropic call is replaced: it reports usage and returns text.
vi.mock("@/lib/ai/anthropic", () => ({
  AnthropicProvider: class {
    readonly name = "anthropic";
    async complete(request: { onUsage?: (u: object) => void }) {
      request.onUsage?.({ provider: "anthropic", model: "m", inputTokens: 1200, outputTokens: 300, seconds: 1 });
      return "a draft";
    }
  },
}));

const post = (body: string, headers: Record<string, string> = {}) =>
  new Request("http://localhost:3000/api/x", { method: "POST", headers: { host: "localhost:3000", ...headers }, body });

const USER = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";

function fakeLedger() {
  const events: string[] = [];
  const ledger: UsageLedger = {
    start: async (kind) => (events.push(`start ${kind}`), "call-1"),
    finish: async (id, outcome, tokens) => {
      events.push(`finish ${id} ${outcome} ${tokens ? `${tokens.inputTokens}/${tokens.outputTokens}` : "-"}`);
    },
  };
  return { ledger, events };
}

/** A Supabase client whose rpc answers from a script. */
function rpcClient(answer: (fn: string, args: Record<string, unknown>) => { data?: unknown; error?: { message: string; code?: string } }) {
  const calls: [string, Record<string, unknown>][] = [];
  const db = {
    rpc: async (fn: string, args: Record<string, unknown>) => {
      calls.push([fn, args]);
      return { data: null, error: null, ...answer(fn, args) };
    },
  } as unknown as SupabaseClient;
  return { db, calls };
}

afterEach(() => {
  delete process.env.CC_STORAGE;
  delete process.env.ANTHROPIC_API_KEY;
  delete process.env.AI_PROVIDER;
  vi.restoreAllMocks();
});

describe("metered calls", () => {
  it("runs the work directly when there is no ledger (the local version)", async () => {
    await expect(metered("narrative", async () => "ok", null)).resolves.toBe("ok");
  });

  it("starts the call before the work and finishes it with the token counts", async () => {
    const { ledger, events } = fakeLedger();
    const result = await metered(
      "narrative",
      async (report) => {
        events.push("work");
        report({ inputTokens: 10, outputTokens: 5 });
        return "draft";
      },
      ledger,
    );
    expect(result).toBe("draft");
    expect(events).toEqual(["start narrative", "work", "finish call-1 ok 10/5"]);
  });

  it("records a failed call and passes the error on", async () => {
    const { ledger, events } = fakeLedger();
    const boom = new AppError(503, "AI_UNREACHABLE", "down");
    await expect(metered("revise", async () => Promise.reject(boom), ledger)).rejects.toBe(boom);
    expect(events).toEqual(["start revise", "finish call-1 failed -"]);
  });

  it("does no work when the ledger refuses", async () => {
    const work = vi.fn(async () => "never");
    const ledger: UsageLedger = { start: async () => Promise.reject(new AppError(429, "AI_DAILY_LIMIT", "x")), finish: vi.fn() };
    await expect(metered("narrative", work, ledger)).rejects.toMatchObject({ code: "AI_DAILY_LIMIT" });
    expect(work).not.toHaveBeenCalled();
    expect(ledger.finish).not.toHaveBeenCalled();
  });

  it("lets the photographer's request wait for a background helper, while a helper never waits", async () => {
    vi.useFakeTimers();
    try {
      const busy = new AppError(409, "AI_ALREADY_RUNNING", "x");
      let refusals = 2;
      const start = vi.fn(async () => {
        if (refusals > 0) {
          refusals--;
          throw busy;
        }
        return "call-1";
      });
      const ledger: UsageLedger = { start, finish: vi.fn(async () => {}) };
      const done = metered("carousel", async () => "draft", ledger);
      await vi.advanceTimersByTimeAsync(6000);
      await expect(done).resolves.toBe("draft");
      expect(start).toHaveBeenCalledTimes(3);

      const helperStart = vi.fn(async () => Promise.reject(busy));
      const helper = metered("suggest", async () => "x", { start: helperStart, finish: vi.fn() });
      await expect(helper).rejects.toMatchObject({ code: "AI_ALREADY_RUNNING" });
      expect(helperStart).toHaveBeenCalledTimes(1);
    } finally {
      vi.useRealTimers();
    }
  });
});

describe("Supabase ledger", () => {
  it.each([
    ["cc_busy", 409, "AI_ALREADY_RUNNING"],
    ["cc_daily_limit", 429, "AI_DAILY_LIMIT"],
    ["cc_site_limit", 429, "AI_SITE_LIMIT"],
  ])("turns %s into a clear %i", async (message, status, code) => {
    const { db } = rpcClient(() => ({ error: { message, code: "P0001" } }));
    await expect(new SupabaseLedger(db).start("narrative")).rejects.toMatchObject({ status, code });
  });

  it("fails closed when the ledger cannot be reached", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const { db } = rpcClient(() => ({ error: { message: "connection refused" } }));
    await expect(new SupabaseLedger(db).start("narrative")).rejects.toMatchObject({ status: 503, code: "AI_UNAVAILABLE" });
  });
});

describe("hosted AI", () => {
  it("meters every AI call through the signed-in user's own ledger", async () => {
    process.env.CC_STORAGE = "supabase";
    process.env.ANTHROPIC_API_KEY = "sk-ant-test";
    const { db, calls } = rpcClient((fn) => (fn === "start_ai_call" ? { data: "call-9" } : {}));
    const { getProvider } = await import("@/lib/ai/provider");
    const text = await runWithStorage(new SupabaseStorage(db, USER), async () =>
      (await getProvider()).complete({ kind: "narrative", system: "", user: "", images: [] }),
    );
    expect(text).toBe("a draft");
    expect(calls).toEqual([
      ["start_ai_call", { p_kind: "narrative" }],
      ["finish_ai_call", { p_id: "call-9", p_outcome: "ok", p_input_tokens: 1200, p_output_tokens: 300 }],
    ]);
  });

  it("never serves placeholder drafts or transcripts to hosted users", async () => {
    process.env.CC_STORAGE = "supabase";
    vi.spyOn(console, "error").mockImplementation(() => {});
    const { getProvider } = await import("@/lib/ai/provider");
    await expect(getProvider()).rejects.toMatchObject({ status: 503, code: "AI_UNAVAILABLE" });
    const { getTranscriptionProvider } = await import("@/lib/transcription/provider");
    await expect(getTranscriptionProvider("auto")).rejects.toMatchObject({ status: 503, code: "TRANSCRIPTION_UNAVAILABLE" });
  });

  it("keeps the local version's placeholder writer for offline use", async () => {
    const { getProvider } = await import("@/lib/ai/provider");
    expect((await getProvider()).name).toBe("mock");
  });
});

describe("request limits", () => {
  it("refuses an oversized JSON body whether or not its size is declared", async () => {
    const big = JSON.stringify({ text: "x".repeat(600 * 1024) });
    await expect(readJson(post(big))).rejects.toMatchObject({ status: 413 });
    await expect(readJson(post("{}", { "content-length": String(10 * 1024 * 1024) }))).rejects.toMatchObject({ status: 413 });
    await expect(readJson(post('{"ok":true}'))).resolves.toEqual({ ok: true });
  });

  it("refuses an oversized photo upload before reading it", async () => {
    const { POST } = await import("@/app/api/projects/[id]/photos/route");
    const response = await POST(post("x", { "content-length": String(20 * 1024 * 1024), "content-type": "multipart/form-data; boundary=x" }), {
      params: Promise.resolve({ id: "00000000-0000-4000-8000-000000000000" }),
    });
    expect(response.status).toBe(413);
    expect((await response.json()).error.message).toMatch(/5 MB/);
  });

  it("caps hosted recordings below the host's request limit", async () => {
    const { maxAudioBytes, MAX_AUDIO_BYTES, MAX_HOSTED_AUDIO_BYTES } = await import("@/lib/voice");
    expect(maxAudioBytes()).toBe(MAX_AUDIO_BYTES);
    process.env.CC_STORAGE = "supabase";
    expect(maxAudioBytes()).toBe(MAX_HOSTED_AUDIO_BYTES);
    expect(MAX_HOSTED_AUDIO_BYTES).toBeLessThan(4.5 * 1024 * 1024);
  });
});

describe("server error log", () => {
  it("records the route and the kind of error, never what was sent", async () => {
    const logged: string[] = [];
    vi.spyOn(console, "error").mockImplementation((...args) => void logged.push(args.join(" ")));
    const route = handle(async (request: Request) => {
      await readJson(request);
      throw new TypeError("Cannot read properties of undefined");
    });
    const response = await route(post(JSON.stringify({ note: "Priya and Daniel, Lake Como, first look at 3pm" })));
    expect(response.status).toBe(500);
    expect(await response.json()).toEqual({ error: { code: "INTERNAL", message: "Something went wrong on the server." } });
    expect(logged).toEqual(["[server error] POST /api/x TypeError: Cannot read properties of undefined"]);
  });
});
