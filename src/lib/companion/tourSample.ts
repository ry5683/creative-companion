/**
 * The tour's sample shoot, on the browser's side: the photos, name and
 * note the tour fills in on New shoot, and the events the tour and the New
 * shoot page talk through. The server half (making the shoot with its
 * posts already written) is lib/sampleShoot.ts. No server imports.
 */

/** The sample photos, in order (the first is the cover). Made-up café, CC0 photos (see lib/sampleShoot.ts). */
export const SAMPLE_PHOTOS = [1, 2, 3, 4].map((n) => ({
  src: `/sample-shoot/${n}.jpg`,
  thumb: `/sample-shoot/${n}-thumb.jpg`,
  name: `juniper-${n}.jpg`,
}));

export const SAMPLE_NAME = "Sample: Saturday at Juniper Café";

/** What the tour types into "What happened at the shoot?". */
export const SAMPLE_NOTE =
  "Slow Saturday morning at Juniper, the little corner café. First latte of the day had a fern on top, and Miso, the café cat, took the window seat and supervised the whole shoot.";

/**
 * What the tour asks New shoot to do with the sample:
 * - over: show the drop box as if photos are being dragged over it (or not)
 * - photos: add the sample photos, one after another
 * - name / make / note: fill in the name, pick every kind of post the plan can make, type the note
 * - clear: the tour ended; put the form back as it was
 */
export type SampleStep = { step: "over"; on: boolean } | { step: "photos" | "name" | "make" | "note" | "clear" };
export const SAMPLE_STEP_EVENT = "cc-tour-sample-step";
/** Fired by New shoot once the sample shoot is made, with its id, just before it opens. */
export const SAMPLE_MADE_EVENT = "cc-tour-sample-made";

/** Remembered in this browser while a sample shoot exists, so one left behind (a closed tab) is cleaned up on the next visit. */
export const SAMPLE_KEY = "cc-sample-shoot";

export function sampleStep(detail: SampleStep): void {
  if (typeof window !== "undefined") window.dispatchEvent(new CustomEvent(SAMPLE_STEP_EVENT, { detail }));
}

/**
 * How long to leave words on screen before he does anything, so they can
 * be read first: about 230 words a minute (a relaxed reading pace), plus a
 * moment to find the words, between 1.8 and 9 seconds.
 */
export function readingMs(text: string): number {
  const words = text.trim().split(/\s+/).filter(Boolean).length;
  return Math.round(Math.min(9000, Math.max(1800, 900 + words * 260)));
}
