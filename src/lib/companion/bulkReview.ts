import type { BulkChange } from "../bulkEdit";

/**
 * Asking you to check a bulk edit (lib/bulkEdit.ts): the voice agent calls
 * reviewBulk() with the changes he worked out, the before/after list opens
 * (components/BulkReview.tsx), and the promise gives back the changes you
 * kept, or null when you said no. Browser only.
 */

export const BULK_REVIEW_EVENT = "cc-bulk-review";

export interface BulkReviewRequest {
  changes: BulkChange[];
  /** What you asked for, as the list's heading. */
  title: string;
  answer: (kept: BulkChange[] | null) => void;
}

export function reviewBulk(changes: BulkChange[], title: string): Promise<BulkChange[] | null> {
  return new Promise((resolve) => {
    window.dispatchEvent(new CustomEvent<BulkReviewRequest>(BULK_REVIEW_EVENT, { detail: { changes, title, answer: resolve } }));
  });
}
