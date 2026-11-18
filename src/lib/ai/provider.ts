import type { DraftKind, Project } from "../types";

export interface AIImage {
  label: string;
  mimeType: string;
  base64: string;
}

export interface AIRequest {
  /**
   * "voice" asks for a brand voice profile instead of a draft. "question"
   * is used only by the question experiment, outside the app.
   */
  kind: DraftKind | "voice" | "question";
  system: string;
  user: string;
  images: AIImage[];
  /** Structured inputs, used by the mock provider. */
  project?: Project;
  narrative?: string;
  /** For a revision: the ids of the parts to rewrite. */
  revise?: string[];
  /**
   * How hard the model should think. Unset uses the model's default
   * ("high" on Claude Sonnet 5.5). Lower is faster and cheaper.
   */
  effort?: "low" | "medium" | "high";
  /** Called once with what the request cost, for measuring. */
  onUsage?: (usage: AIUsage) => void;
}

export interface AIUsage {
  provider: string;
  model: string;
  inputTokens: number;
  /** Includes thinking tokens, which are billed but not returned. */
  outputTokens: number;
  seconds: number;
}

/** The only surface the rest of the app sees. Swap providers behind it. */
export interface AIProvider {
  readonly name: string;
  complete(request: AIRequest): Promise<string>;
}

export function providerName(): "anthropic" | "mock" {
  const chosen = process.env.AI_PROVIDER?.toLowerCase();
  if (chosen === "mock") return "mock";
  if (chosen === "anthropic") return "anthropic";
  return process.env.ANTHROPIC_API_KEY ? "anthropic" : "mock";
}

export async function getProvider(): Promise<AIProvider> {
  if (providerName() === "anthropic") {
    const { AnthropicProvider } = await import("./anthropic");
    return new AnthropicProvider();
  }
  const { MockProvider } = await import("./mock");
  return new MockProvider();
}
