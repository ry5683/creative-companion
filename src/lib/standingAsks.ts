import { OUTPUT_KINDS, type OutputKind } from "./types";

/**
 * Standing asks: what you told the companion to always do with a kind of
 * shoot ("always make a carousel and a blog for weddings"). He keeps them as
 * rules you can see and remove in Teach me, and follows them when he picks
 * the posts for an export (lib/exportDrafts.ts) and when you start a New
 * shoot. Writing habits ("never use exclamation marks") aren't kept here:
 * those go to Teach me's own list (lib/tones.ts). Pure, so the browser and
 * the server share it.
 */

export interface StandingAsk {
  id: string;
  /** What you said, cleaned up: "Always make a social post and blog post for weddings". */
  text: string;
  /** The posts to make. */
  make: OutputKind[];
  /** A word the shoot's name or details must hold ("wedding"), lowercase; empty for every shoot. */
  match: string;
  at: string;
}

export const MAX_STANDING_ASKS = 20;

const words = (value: string) => value.toLowerCase().replace(/[^\p{L}\p{N}\s]/gu, " ").split(/\s+/).filter(Boolean);

/** "weddings" matches "Smith wedding"; "portrait" matches "Portraits at the park". */
function stem(word: string): string {
  return word.replace(/(?:es|s)$/, "");
}

/** One standing ask as sent by the browser or the model, checked; null when it isn't one. */
export function readStandingAsk(raw: unknown): Omit<StandingAsk, "id" | "at"> | null {
  if (!raw || typeof raw !== "object") return null;
  const r = raw as Record<string, unknown>;
  const text = typeof r.text === "string" ? r.text.replace(/\s+/g, " ").trim().slice(0, 160) : "";
  const list = Array.isArray(r.make) ? r.make : [];
  const make = OUTPUT_KINDS.filter((k) => list.includes(k));
  const match = typeof r.match === "string" ? (words(r.match)[0] ?? "").slice(0, 40) : "";
  if (!text || make.length === 0) return null;
  return { text, make, match };
}

/** Keeps only well-formed asks, newest last, at most MAX_STANDING_ASKS. */
export function cleanStandingAsks(raw: unknown): StandingAsk[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .flatMap((item) => {
      const ask = readStandingAsk(item);
      const r = item as Record<string, unknown>;
      return ask && typeof r.id === "string" && typeof r.at === "string" ? [{ ...ask, id: r.id.slice(0, 64), at: r.at.slice(0, 30) }] : [];
    })
    .slice(-MAX_STANDING_ASKS);
}

/**
 * The posts a shoot should get by your standing asks, or null when none
 * applies. One that names a kind of shoot wins over one for every shoot;
 * among those, the newest.
 */
export function standingMake(asks: readonly StandingAsk[], shoot: { name: string; details?: readonly { value: string }[] }): OutputKind[] | null {
  const held = new Set([shoot.name, ...(shoot.details ?? []).map((d) => d.value)].flatMap(words).map(stem));
  const fits = [...asks].reverse().filter((a) => !a.match || held.has(stem(a.match)));
  const best = fits.find((a) => a.match) ?? fits[0];
  return best ? [...best.make] : null;
}
