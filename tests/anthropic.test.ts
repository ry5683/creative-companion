import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const calls: Record<string, unknown>[] = [];
let reply: { stop_reason: string; content: { type: string; text?: string; thinking?: string }[] };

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
});
