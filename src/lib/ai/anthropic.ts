import Anthropic from "@anthropic-ai/sdk";
import { AppError } from "../errors";
import type { AIProvider, AIRequest } from "./provider";

const DEFAULT_MODEL = "claude-sonnet-5-5";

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
    for (const image of request.images) {
      content.push({ type: "text", text: `Photo ${image.label}:` });
      content.push({
        type: "image",
        source: {
          type: "base64",
          media_type: image.mimeType as "image/jpeg" | "image/png" | "image/webp",
          data: image.base64,
        },
      });
    }
    content.push({ type: "text", text: request.user });

    try {
      const message = await client.messages.create({
        model: process.env.ANTHROPIC_MODEL || DEFAULT_MODEL,
        max_tokens: 2500,
        system: request.system,
        messages: [{ role: "user", content }],
      });
      return message.content
        .map((block) => (block.type === "text" ? block.text : ""))
        .join("");
    } catch (error) {
      if (error instanceof Anthropic.AuthenticationError) {
        throw new AppError(502, "AI_AUTH", "The AI provider rejected the API key. Check ANTHROPIC_API_KEY.");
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
