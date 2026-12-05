/**
 * A approves, C asks for a change and S skips for now, as on the buttons.
 * P and X (Lightroom's pick and reject keys) still answer Yes and No. They act only when a review is on screen, nothing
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

export function verdictKey(context: KeyContext): "yes" | "no" | "skip" | null {
  if (!context.reviewActive || context.typing || context.overlayOpen) return null;
  if (context.repeat || context.metaKey || context.ctrlKey || context.altKey) return null;
  const key = context.key.toLowerCase();
  // A, C and S as in the prototype; P and X still work for people used to them.
  if (key === "a" || key === "p") return "yes";
  if (key === "c" || key === "x") return "no";
  if (key === "s") return "skip";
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
