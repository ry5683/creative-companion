import type { Preference } from "./types";

/**
 * The learning mark's stage. It counts only preferences the photographer
 * confirmed (asked to remember, or confirmed on the learning page) and that
 * are still in use, never activity or time, so the mark claims no more than
 * the companion can show.
 */
export type LearningStage = { level: 1 | 2 | 3; label: string; confirmed: number };

export function learningStage(preferences: Preference[]): LearningStage {
  const confirmed = preferences.filter((p) => p.status === "active" && p.strength === "established").length;
  if (confirmed >= 3) return { level: 3, label: "Knows your preferences", confirmed };
  if (confirmed >= 1) return { level: 2, label: "Getting to know you", confirmed };
  return { level: 1, label: "Just met", confirmed };
}
