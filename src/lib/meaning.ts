import { getProvider, type AIProvider } from "./ai/provider";
import { SIMILAR, similarity } from "./scope";

/**
 * Does a new instruction mean the same as something already learned, or the
 * opposite? Shared words alone miss most of this: "I prefer understated
 * captions" and "Don't make my posts overly dramatic" share no words at all,
 * while "Use more exclamation marks" and "No exclamation marks ever" share
 * most of theirs.
 *
 * One short call to the small model answers it, only when something is being
 * learned (a preference saved, or a one-off fix that may be a habit), never
 * for each draft. If the call fails, the caller falls back to word overlap,
 * which is how matching worked before.
 */

/** Something already learned or said, that a new instruction is compared with. */
export interface Candidate {
  id: string;
  text: string;
}

/** Which candidates mean the same as the new instruction, and which contradict it. */
export interface Judgment {
  same: string[];
  conflicts: string[];
}

/** At most this many candidates are compared in one call. */
export const MAX_CANDIDATES = 40;

export const MATCH_SYSTEM = `You help a writing assistant remember a photographer's style preferences without saving the same one twice or keeping two that contradict each other.

You are given one NEW instruction and a numbered list of EARLIER instructions from the same photographer.

- "same": earlier instructions that ask for the same thing as NEW, even in completely different words ("I prefer understated captions" and "Don't make my posts overly dramatic" are the same).
- "conflicts": earlier instructions that cannot both be followed with NEW on the same piece of writing ("Never use emojis" and "Add a rocket emoji at the end" conflict). Two instructions about different things never conflict.

An instruction can be in at most one list. When unsure, leave it out.

Reply with a single JSON object and nothing else: {"same":["E2"],"conflicts":["E5"]}`;

/** The request: the new instruction and the earlier ones, labeled E1, E2 and so on. */
export function buildMatchPrompt(text: string, candidates: Candidate[]): string {
  const list = candidates.map((c, i) => `E${i + 1}: ${oneLine(c.text)}`).join("\n");
  return `NEW: ${oneLine(text)}\n\nEARLIER:\n${list}`;
}

function oneLine(text: string): string {
  return text.replace(/\s+/g, " ").trim().slice(0, 400);
}

/** Reads the model's reply back into candidate ids. Anything it can't read counts as no answer (null). */
export function parseMatch(raw: string, candidates: Candidate[]): Judgment | null {
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw.slice(raw.indexOf("{"), raw.lastIndexOf("}") + 1));
  } catch {
    return null;
  }
  if (!parsed || typeof parsed !== "object") return null;
  const pick = (value: unknown): string[] =>
    Array.isArray(value)
      ? [
          ...new Set(
            value
              .map((label) => (typeof label === "string" ? candidates[Number(label.replace(/^E/i, "")) - 1]?.id : undefined))
              .filter((id): id is string => Boolean(id)),
          ),
        ]
      : [];
  const same = pick((parsed as Record<string, unknown>).same);
  const conflicts = pick((parsed as Record<string, unknown>).conflicts).filter((id) => !same.includes(id));
  return { same, conflicts };
}

/** How matching worked before this file: shared words, never a conflict. Also the fallback. */
export function judgeByWords(text: string, candidates: Candidate[]): Judgment {
  return { same: candidates.filter((c) => similarity(c.text, text) >= SIMILAR).map((c) => c.id), conflicts: [] };
}

/**
 * Compares `text` with the candidates using the small model. Returns null
 * when there is nothing to compare or the call fails, so the caller can fall
 * back to word overlap; a failed judgment never blocks saving feedback.
 */
export async function judgeMeaning(text: string, candidates: Candidate[], provider?: AIProvider): Promise<Judgment | null> {
  const list = candidates.slice(0, MAX_CANDIDATES);
  if (!text.trim() || list.length === 0) return null;
  try {
    const ai = provider ?? (await getProvider());
    const raw = await ai.complete({
      kind: "match",
      system: MATCH_SYSTEM,
      user: buildMatchPrompt(text, list),
      images: [],
      size: "small",
      effort: "low",
    });
    return parseMatch(raw, list);
  } catch (error) {
    console.error("Matching by meaning failed; falling back to shared words.", error);
    return null;
  }
}
