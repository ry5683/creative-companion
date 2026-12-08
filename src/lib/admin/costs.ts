/**
 * What the AI costs you, estimated from the tokens each request used.
 * Pure: safe in the browser and on the server, and easy to test.
 *
 * The database keeps each request's kind and token counts (ai_calls), not
 * which model ran it, so the model comes from the kind: short judgments run on the small model (SMALL_MODEL_KINDS), the writing
 * on the main one (lib/ai/anthropic.ts).
 *
 * Prices are per million tokens, from Anthropic's price list (checked
 * Dec 8, 2026). When a price changes, change it here: everything on the
 * admin board follows. Voice notes ("transcribe") are counted but not priced
 * here, because ElevenLabs bills by audio minute, not by token.
 */

export interface ModelPrice {
  label: string;
  /** US dollars per million input tokens. */
  input: number;
  /** US dollars per million output tokens. */
  output: number;
}

export const MODEL_PRICES = {
  main: { label: "Claude Sonnet 5.5", input: 2, output: 10 },
  small: { label: "Claude Haiku 5.5", input: 0.1, output: 0.5 },
} as const satisfies Record<string, ModelPrice>;

/** Kinds that run on the small model. Keep in step with `size: "small"` in the code. */
export const SMALL_MODEL_KINDS: ReadonlySet<string> = new Set(["match", "replies", "seen", "names", "people", "suggest", "seo"]);

/** Kinds that aren't priced by token (see above). */
export const UNPRICED_KINDS: ReadonlySet<string> = new Set(["transcribe"]);

export function priceForKind(kind: string): ModelPrice | null {
  if (UNPRICED_KINDS.has(kind)) return null;
  return SMALL_MODEL_KINDS.has(kind) ? MODEL_PRICES.small : MODEL_PRICES.main;
}

/** Estimated dollars for some requests of one kind. */
export function costOf(kind: string, inputTokens: number, outputTokens: number): number {
  const price = priceForKind(kind);
  if (!price) return 0;
  return (inputTokens * price.input + outputTokens * price.output) / 1_000_000;
}

/** "$0.00", "$0.42", "$12.30", "$1,204". Small amounts keep their cents, so a few cents of AI don't read as nothing. */
export function dollars(amount: number): string {
  const rounded = Math.abs(amount) >= 1000 ? Math.round(amount) : Math.round(amount * 100) / 100;
  return rounded.toLocaleString("en-US", {
    style: "currency",
    currency: "USD",
    minimumFractionDigits: Math.abs(amount) >= 1000 ? 0 : 2,
    maximumFractionDigits: Math.abs(amount) >= 1000 ? 0 : 2,
  });
}

/** Plain names for the kinds of AI request, as the board lists them. Unknown kinds read as themselves. */
const KIND_NAMES: Record<string, string> = {
  narrative: "Shoot stories",
  carousel: "Social posts",
  blog: "Blog posts",
  reel: "TikTok scripts",
  voice: "Learning a brand voice",
  transcribe: "Voice notes",
  question: "Questions about a shoot",
  suggest: "Companion suggestions",
  people: "Spotting people",
  lesson: "Learning from edits",
  shape: "Companion shapes",
  names: "Naming shoots",
  seen: "Describing photos",
  match: "Matching what you taught",
  sample: "Quick-start sample",
  week: "Week planner",
  replies: "Reply drafts",
  act: "Voice commands",
};

export function kindName(kind: string): string {
  return KIND_NAMES[kind] ?? kind.charAt(0).toUpperCase() + kind.slice(1);
}
