import type { Preference } from "./types";

/** True for a preference learned from the photographer's edits. Safe to use in the browser. */
export function learnedFromEdits(preference: Preference): boolean {
  return preference.origin === "inferred" && preference.evidence.some((e) => e.type === "edited");
}
