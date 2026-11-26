/**
 * P answers Yes and X answers No, the keys photographers already use to pick
 * and reject in Lightroom. They act only when a review is on screen, nothing
 * is being typed, no menu or sheet is open, and no other key is held, so a
 * stray letter can never approve or reject a draft.
 */
export interface KeyContext {
  key: string;
  repeat: boolean;
  metaKey: boolean;
  ctrlKey: boolean;
  altKey: boolean;
  /** The focused element is a text field, select or editable area. */
  typing: boolean;
  /** A menu or dialog (such as the photos and notes sheet) is open. */
  overlayOpen: boolean;
  /** A review is waiting on screen and nothing is busy. */
  reviewActive: boolean;
}

export function verdictKey(context: KeyContext): "yes" | "no" | null {
  if (!context.reviewActive || context.typing || context.overlayOpen) return null;
  if (context.repeat || context.metaKey || context.ctrlKey || context.altKey) return null;
  const key = context.key.toLowerCase();
  if (key === "p") return "yes";
  if (key === "x") return "no";
  return null;
}

/** Reads the parts of the page that decide whether a key may act. */
export function keyContextFromEvent(event: KeyboardEvent, reviewActive: boolean): KeyContext {
  const target = event.target as HTMLElement | null;
  const tag = target?.tagName ?? "";
  const typing = tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT" || !!target?.isContentEditable;
  const overlayOpen = !!document.querySelector('[role="menu"], [role="dialog"][aria-modal="true"]');
  return {
    key: event.key,
    repeat: event.repeat,
    metaKey: event.metaKey,
    ctrlKey: event.ctrlKey,
    altKey: event.altKey,
    typing,
    overlayOpen,
    reviewActive,
  };
}
