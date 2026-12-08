import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const calls: Record<string, unknown>[] = [];
let reply: {
  stop_reason: string;
  content: { type: string; text?: string; thinking?: string }[];
  usage?: { input_tokens: number; output_tokens: number };
};

// A stand-in for the Anthropic SDK: records requests and returns `reply`.
vi.mock("@anthropic-ai/sdk", () => {
  class APIError extends Error {
    status?: number;
  }
  class FakeAnthropic {
    static APIError = APIError;
    static AuthenticationError = class extends APIError {};
    static RateLimitError = class extends APIError {};
    static APIConnectionError = class extends APIError {};
    messages = {
      create: async (body: Record<string, unknown>) => {
        calls.push(body);
        return reply;
      },
    };
  }
  return { default: FakeAnthropic };
});

const { AnthropicProvider, MAX_TOKENS } = await import("@/lib/ai/anthropic");

const request = { kind: "narrative" as const, system: "s", user: "u", images: [] };

describe("Anthropic provider", () => {
  beforeEach(() => {
    process.env.ANTHROPIC_API_KEY = "k";
    calls.length = 0;
  });
  afterEach(() => {
    delete process.env.ANTHROPIC_API_KEY;
  });

  it("leaves room for thinking and returns only the reply text", async () => {
    reply = { stop_reason: "end_turn", content: [{ type: "thinking", thinking: "hmm" }, { type: "text", text: '{"ok":true}' }] };
    expect(await new AnthropicProvider().complete(request)).toBe('{"ok":true}');
    expect(calls[0].max_tokens).toBe(MAX_TOKENS);
    expect(MAX_TOKENS).toBeGreaterThanOrEqual(16_000);
  });

  it("says when the reply was cut off, and keeps what arrived for diagnosis", async () => {
    reply = { stop_reason: "max_tokens", content: [{ type: "thinking", thinking: "long" }, { type: "text", text: '{"concept":"A day built' }] };
    await expect(new AnthropicProvider().complete(request)).rejects.toMatchObject({
      code: "AI_TRUNCATED",
      aiReply: '{"concept":"A day built',
    });
  });

  it("passes an effort level only when asked, and reports token usage", async () => {
    reply = { stop_reason: "end_turn", content: [{ type: "text", text: "{}" }], usage: { input_tokens: 1200, output_tokens: 340 } };
    const seen: unknown[] = [];
    await new AnthropicProvider().complete({ ...request, effort: "low", onUsage: (u) => seen.push(u) });
    expect(calls[0].output_config).toEqual({ effort: "low" });
    expect(seen).toEqual([expect.objectContaining({ provider: "anthropic", inputTokens: 1200, outputTokens: 340 })]);
    await new AnthropicProvider().complete(request);
    expect(calls[1].output_config).toBeUndefined();
  });

  it("caches the instructions and the photos, so the next call on the same shoot costs less", async () => {
    reply = { stop_reason: "end_turn", content: [{ type: "text", text: "{}" }] };
    const image = { mimeType: "image/jpeg", base64: "AAAA" };
    await new AnthropicProvider().complete({ ...request, images: [{ label: "P1", ...image }, { label: "P2", ...image }] });
    const system = calls[0].system as { cache_control?: unknown }[];
    expect(system[0].cache_control).toEqual({ type: "ephemeral" });
    const content = (calls[0].messages as { content: { type: string; cache_control?: unknown }[] }[])[0].content;
    const images = content.filter((b) => b.type === "image");
    expect(images.map((b) => Boolean(b.cache_control))).toEqual([false, true]);
    // What was asked comes after the cached photos, so it never breaks the cache.
    expect(content.at(-1)).toMatchObject({ type: "text", text: "u" });
  });
});
