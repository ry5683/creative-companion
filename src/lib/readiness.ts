/**
 * Features that only show once they work end to end. Pure: shared by the
 * browser and the server.
 *
 * The rule (docs/how-the-code-works.md, "Conventions"): people never see a
 * feature until every step it needs is done, including the steps only the
 * founder can take (a database migration, a key on Vercel, a platform
 * approving the app). Until then it isn't there at all: no button, no
 * menu item, no plan line, no "coming soon".
 *
 * The server checks each one for real (lib/readinessServer.ts): settings
 * present, the database tables there, Stripe's prices found, and so on.
 * The browser asks GET /api/features for the ones that are on
 * (lib/useFeatures.ts); signed-out pages get them from the server directly.
 * The admin board's Setup section lists every feature with the steps still
 * missing.
 */

export const READY_FEATURES = [
  "reviewLinks",
  "kindWords",
  "connectCodes",
  "payments",
  "planReminders",
  "pinterestGoogle",
  "push",
  "signInApple",
  "signInGoogle",
  "passkeys",
  "askForAccess",
  "inviteCodes",
  "earlyAccessList",
  "feedback",
  "galleryLinks",
] as const;

export type ReadyFeature = (typeof READY_FEATURES)[number];

export function isReadyFeature(value: unknown): value is ReadyFeature {
  return typeof value === "string" && (READY_FEATURES as readonly string[]).includes(value);
}

/** One feature as the admin board's Setup section shows it. */
export interface FeatureStatus {
  id: string;
  name: string;
  /** What people see once it's on, in their words. */
  shows: string;
  on: boolean;
  /** What's still to do, in order, each a step the founder can follow. Empty when on. */
  missing: string[];
}
