import { AppError } from "../errors";
import { isHosted } from "../storage";
import { metered as meter } from "../usage";
import type { DraftKind, Project } from "../types";

/**
 * The one way the app asks an AI for text. providerName() picks Claude when a
 * key is set, or the offline placeholder writer (mock.ts) otherwise or when
 * AI_PROVIDER=mock. Hosted, each call is counted against the person's limits.
 */

export interface AIImage {
  label: string;
  mimeType: string;
  base64: string;
}

export interface AIRequest {
  /**
   * "voice" asks for a brand voice profile instead of a draft. "lesson"
   * asks what the photographer's edits teach (see ../editLessons). "people"
   * fills in who is in photos from Lightroom or Resolve tags (see ../people).
   * "question" is used only by the question experiment, outside the app.
   * "shape" draws the companion a costume (see ../shapeDraw). "names"
   * suggests names for a new shoot and "seen" notes what is in its photos
   * (see ../newShoot). "match" compares a new instruction with what was
   * already learned (see ../meaning). "sample" writes the first caption in a
   * new photographer's voice (see ../quickStart). "week" plans a week of
   * posts from one shoot (see ../weekPlanServer). "replies" sorts comments
   * and messages and drafts answers (see ../social/repliesServer). "act"
   * plans what to tap on the page for something said to the companion
   * (see ../voiceAgent/agent).
   */
  kind: DraftKind | "voice" | "question" | "lesson" | "people" | "suggest" | "shape" | "names" | "seen" | "match" | "sample" | "week" | "replies" | "act";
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
  /**
   * "small" runs on the small, fast model (Claude Haiku 5.5 unless
   * ANTHROPIC_SMALL_MODEL says otherwise), for quick judgments such as
   * "do these two instructions mean the same thing?". Unset uses the main model.
   */
  size?: "small";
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
    return metered(new AnthropicProvider());
  }
  // The placeholder writer is for trying the app offline. Hosted users must
  // never get placeholder text presented as a draft.
  if (isHosted()) {
    console.error("Hosted with no AI key: ANTHROPIC_API_KEY is missing.");
    throw new AppError(503, "AI_UNAVAILABLE", "The AI is not available right now. Please try again later.");
  }
  const { MockProvider } = await import("./mock");
  return new MockProvider();
}

/**
 * The provider for the public demo, where visitors have no account and so
 * no usage ledger. Its calls are counted by lib/publicLimits.ts instead,
 * before they are made. Never use this for a signed-in person's work.
 */
export async function getDemoProvider(): Promise<AIProvider> {
  if (providerName() === "anthropic") {
    const { AnthropicProvider } = await import("./anthropic");
    return new AnthropicProvider();
  }
  if (isHosted()) throw new AppError(503, "AI_UNAVAILABLE", "The AI is not available right now.");
  const { MockProvider } = await import("./mock");
  return new MockProvider();
}

/** Every call is started in the usage ledger first (hosted only; see ../usage). */
function metered(inner: AIProvider): AIProvider {
  return {
    name: inner.name,
    complete: (request) =>
      meter(request.kind, (report) =>
        inner.complete({
          ...request,
          onUsage: (usage) => {
            report(usage);
            request.onUsage?.(usage);
          },
        }),
      ),
  };
}
