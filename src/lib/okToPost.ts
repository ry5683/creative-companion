/**
 * "OK to post?" for each shoot: what the client agreed to. Not every
 * contract says the photographer may share the photos, so each shoot can
 * say "Client said yes", "Yes, with limits" (no children's faces, no names,
 * no place) or "Don't post". Shared by the browser and the server.
 *
 * Where it's respected:
 * - Writing (lib/prompts.ts): the limits go to the writer with every draft;
 *   a "Don't post" shoot gets no posts written.
 * - Posting: a "Don't post" shoot can't be scheduled, posted, sent to the
 *   week plan or put in a posting kit, and setting it takes the shoot's
 *   waiting posts off the calendar (lib/service.ts).
 * - Learning and throwbacks: a "Don't post" shoot is never used as an
 *   example of the person's writing or brought back later (isPrivateShoot
 *   in lib/examples.ts).
 * Not set means the photographer hasn't said; it posts as before.
 */

export const OK_TO_POST = ["yes", "limits", "no"] as const;
export type OkToPost = (typeof OK_TO_POST)[number];

export const OK_TO_POST_LABELS: Record<OkToPost, string> = {
  yes: "Client said yes",
  limits: "Yes, with limits",
  no: "Don't post",
};

export const POST_LIMITS = ["noKidsFaces", "noFaces", "noNames", "noPlace"] as const;
export type PostLimit = (typeof POST_LIMITS)[number];

export const POST_LIMIT_LABELS: Record<PostLimit, string> = {
  noKidsFaces: "No children's faces",
  noFaces: "No one's face",
  noNames: "No names",
  noPlace: "Don't say where",
};

/** What the writer is told for each limit. */
const LIMIT_RULES: Record<PostLimit, string> = {
  noKidsFaces:
    "Do not choose any photo where a child's face can be seen, for the slides, the cover or the blog. If too few photos are left, use fewer slides.",
  noFaces: "Do not choose any photo where a person's face can be seen clearly. Prefer details, hands, backs, silhouettes and places.",
  noNames: "Never write anyone's name, not the client's and not their family's, even if the details or notes give one. Say \"the couple\", \"the family\" or similar.",
  noPlace: "Never say where the shoot happened: no venue, town, address or landmark, even if the details or notes give one.",
};

/** The longest note about the limits. */
export const MAX_LIMIT_NOTE = 300;

/** The setting as stored, or undefined for anything else. */
export function readOkToPost(value: unknown): OkToPost | undefined {
  return (OK_TO_POST as readonly unknown[]).includes(value) ? (value as OkToPost) : undefined;
}

/** Known limits only, each once, in order. */
export function readPostLimits(value: unknown): PostLimit[] {
  if (!Array.isArray(value)) return [];
  return POST_LIMITS.filter((limit) => value.includes(limit));
}

/** The note as typed (spaces kept, so saving while typing doesn't eat them); trimmed where it's used. */
export const readLimitNote = (value: unknown): string =>
  typeof value === "string" ? value.replace(/[<>]/g, "").replace(/[\r\n\t]+/g, " ").slice(0, MAX_LIMIT_NOTE) : "";

/** The part of a shoot that says what may be posted. */
export interface Permission {
  okToPost?: OkToPost;
  postLimits?: PostLimit[];
  postLimitNote?: string;
}

/** False only when the client said not to post. */
export const mayPost = (shoot: Permission): boolean => shoot.okToPost !== "no";

/** Said wherever a "Don't post" shoot is asked to post. */
export const NOT_OK_MESSAGE = "This shoot is set to Don't post, so nothing from it can be posted. Change OK to post? under Photos and notes if the client agrees.";

/** The writer's instructions for a shoot with limits, or "" when there are none. */
export function limitsForWriter(shoot: Permission): string {
  if (shoot.okToPost !== "limits") return "";
  const rules = (shoot.postLimits ?? []).map((l) => `- ${LIMIT_RULES[l]}`);
  if (shoot.postLimitNote?.trim()) rules.push(`- The client also asked: ${shoot.postLimitNote.trim()}`);
  if (!rules.length) return "";
  return `WHAT THE CLIENT AGREED TO (must be followed in every draft, over anything else here)\n${rules.join("\n")}`;
}
