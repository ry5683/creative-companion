/** Testers' notes to the founder. Shared by the feedback form and its route. */

export const MAX_FEEDBACK_CHARS = 4000;

/** The page a note was sent from, without anything after "?" (a post kit link carries its key there). */
export function feedbackPage(input: unknown): string {
  if (typeof input !== "string" || !input.startsWith("/") || input.startsWith("//")) return "(unknown page)";
  return input.split(/[?#]/)[0].replace(/[^\w\-./]/g, "").slice(0, 200) || "/";
}
