import Anthropic from "@anthropic-ai/sdk";
import { AppError } from "../errors";
import { isHosted } from "../storage";
import type { AIProvider, AIRequest } from "./provider";

/**
 * Writes drafts with Anthropic's Claude. Server only: the API key never
 * reaches the browser. Used when ANTHROPIC_API_KEY is set (see provider.ts).
 */

const DEFAULT_MODEL = "claude-sonnet-5-5";
/** For requests marked size "small": short judgments where speed and cost matter more than depth. */
const SMALL_MODEL = "claude-haiku-5-5";
/** Room for a small request's thinking and its short JSON reply. */
const SMALL_MAX_TOKENS = 4_000;

/**
 * The limit covers the model's thinking as well as its reply. Claude Sonnet
 * 5.5 thinks by default, and the thinking is not returned to us, so a limit
 * sized for the reply alone (it was 2,500) cut replies off mid-sentence.
 * The reply itself stays short; this is room, not a target.
 */
export const MAX_TOKENS = 16_000;

/**
 * Calls Anthropic's Messages API from the server. The key is read from the
 * environment and never reaches the browser.
 */
export class AnthropicProvider implements AIProvider {
  readonly name = "anthropic";

  async complete(request: AIRequest): Promise<string> {
    const apiKey = process.env.ANTHROPIC_API_KEY;
    if (!apiKey) {
      throw new AppError(
        500,
        "AI_NOT_CONFIGURED",
        "No AI key is configured. Add ANTHROPIC_API_KEY to .env.local and restart.",
      );
    }
    const client = new Anthropic({ apiKey, timeout: 90_000, maxRetries: 1 });

    const content: Anthropic.ContentBlockParam[] = [];
    request.images.forEach((image, index) => {
      content.push({ type: "text", text: `Photo ${image.label}:` });
      content.push({
        type: "image",
        source: {
          type: "base64",
          media_type: image.mimeType as "image/jpeg" | "image/png" | "image/webp",
          data: image.base64,
        },
        // Cache the photos: the same shoot's photos go out with each draft,
        // revision and week plan, usually minutes apart. A cached read costs
        // a tenth of sending them again (billedInputTokens below counts it).
        ...(index === request.images.length - 1 ? { cache_control: { type: "ephemeral" as const } } : {}),
      });
    });
    content.push({ type: "text", text: request.user });

    const small = request.size === "small";
    const model = small ? process.env.ANTHROPIC_SMALL_MODEL || SMALL_MODEL : process.env.ANTHROPIC_MODEL || DEFAULT_MODEL;
    const started = performance.now();
    try {
      const message = await client.messages.create({
        model,
        max_tokens: small ? SMALL_MAX_TOKENS : MAX_TOKENS,
        // The instructions are cached too, so calls of the same kind share them.
        system: [{ type: "text", text: request.system, cache_control: { type: "ephemeral" } }],
        messages: [{ role: "user", content }],
        ...(request.effort ? { output_config: { effort: request.effort } } : {}),
      });
      request.onUsage?.({
        provider: this.name,
        model,
        inputTokens: billedInputTokens(message.usage),
        outputTokens: message.usage?.output_tokens ?? 0,
        seconds: Math.round((performance.now() - started) / 10) / 100,
      });
      const text = message.content.map((block) => (block.type === "text" ? block.text : "")).join("");
      if (message.stop_reason === "max_tokens") {
        const cut = new AppError(502, "AI_TRUNCATED", "The AI ran out of room before finishing. Try again.");
        cut.aiReply = text.slice(0, 20_000);
        throw cut;
      }
      return text;
    } catch (error) {
      if (error instanceof AppError) throw error;
      if (error instanceof Anthropic.AuthenticationError) {
        if (isHosted()) {
          console.error("Anthropic rejected ANTHROPIC_API_KEY.");
          throw new AppError(503, "AI_UNAVAILABLE", "The AI is not available right now. Please try again later.");
        }
        throw new AppError(502, "AI_AUTH", "The AI provider rejected the API key. Check ANTHROPIC_API_KEY.");
      }
      if (error instanceof Anthropic.APIError && error.status === 529) {
        throw new AppError(503, "AI_BUSY", "The AI provider is overloaded right now. Wait a minute and try again; your work is saved.");
      }
      if (error instanceof Anthropic.RateLimitError) {
        throw new AppError(503, "AI_BUSY", "The AI provider is rate limiting requests. Wait a moment and try again.");
      }
      if (error instanceof Anthropic.APIConnectionError) {
        throw new AppError(503, "AI_UNREACHABLE", "Could not reach the AI provider. Check your connection and try again.");
      }
      if (error instanceof Anthropic.APIError) {
        throw new AppError(502, "AI_FAILED", `The AI provider returned an error (${error.status ?? "unknown"}). Try again.`);
      }
      throw error;
    }
  }
}

/**
 * Input tokens as they are billed, in plain input-token terms, so the admin
 * board's cost stays right without tracking cache use separately. Writing to
 * the cache costs 1.25 times a plain input token (5-minute cache) and reading
 * from it a tenth, on both models.
 */
export function billedInputTokens(
  usage: { input_tokens?: number | null; cache_creation_input_tokens?: number | null; cache_read_input_tokens?: number | null } | null | undefined,
): number {
  if (!usage) return 0;
  return Math.round((usage.input_tokens ?? 0) + (usage.cache_creation_input_tokens ?? 0) * 1.25 + (usage.cache_read_input_tokens ?? 0) * 0.1);
}
