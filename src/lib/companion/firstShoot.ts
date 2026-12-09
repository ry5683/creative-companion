/**
 * Your first real shoot, right after the tour: "Make my first shoot" on
 * the tour's last stop opens New shoot, and he gives one short hint at
 * each step, waiting for you to do the step (the photos) or to tap
 * "Next tip" (the steps you can skip). Shown by
 * components/companion/FirstShootHints.tsx, once.
 */

/** Set by the tour's last stop; New shoot reads and clears the key, so the hints show once. */
export const FIRST_SHOOT_KEY = "cc-first-shoot";

export type FirstShootHint = {
  id: string;
  /** What the hint points at on New shoot. */
  at: string;
  title: string;
  text: string;
  /** What a phone says instead (picking from the camera roll, not dragging). */
  phoneText?: string;
  /** Waits for you to add photos; the rest wait for "Next tip". */
  waitsForPhotos?: boolean;
};

export const FIRST_SHOOT_HINTS: FirstShootHint[] = [
  {
    id: "photos",
    at: '[data-guide="new-photos"] button[data-file-picker]',
    title: "Start here: your photos",
    text: "Drag 5 to 10 photos from one shoot into this box, or click the box to pick them. Videos work too.",
    phoneText: "Tap this box and pick 5 to 10 photos from one shoot. Videos work too.",
    waitsForPhotos: true,
  },
  {
    id: "note",
    at: "#ns-note",
    title: "A line about the day",
    text: "Who the shoot was for, where you were, a moment you loved. Type a line or tap your square and talk.",
  },
  {
    id: "make",
    at: '[data-guide="new-make"]',
    title: "Pick what to make",
    text: "Tap the kinds of posts you want. Already picked? Then you're set.",
  },
  {
    id: "more",
    at: '[data-guide="new-more"]',
    title: "More options, if you like",
    text: "Tap “More options” to name the shoot or say the shoot is for a client. You can skip this: I'll suggest a name.",
  },
  {
    id: "write",
    at: '[data-guide="new-write"]',
    title: "Ready? Tap “Write”",
    text: "I'll write your posts in about a minute, and you check them before anything goes anywhere.",
  },
];

/** Reads and clears the key: true once, right after "Make my first shoot". */
export function takeFirstShoot(): boolean {
  try {
    const on = localStorage.getItem(FIRST_SHOOT_KEY) === "on";
    localStorage.removeItem(FIRST_SHOOT_KEY);
    return on;
  } catch {
    return false;
  }
}
