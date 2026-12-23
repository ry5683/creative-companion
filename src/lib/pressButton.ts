/**
 * "Press Looks good": finds the button on screen whose name best matches
 * what was said, and presses it, so anything a tap can do, voice can too.
 * Never presses buttons that delete, publish, send or pay (RISKY in
 * lib/voiceAgent/plan.ts, one list for all of voice): the companion asks
 * first (lib/voiceAgent/run.ts), or it needs a real tap.
 * Browser only.
 */

import { pageScroller } from "./pageScroll";
import { reduceMotion } from "@/lib/access";
import { RISKY } from "./voiceAgent/plan";

const words = (s: string) =>
  s
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s]/gu, " ")
    .split(/\s+/)
    .filter((w) => w && !["the", "a", "an", "button", "my"].includes(w));

export type Pressed = { ok: true; label: string } | { ok: false; reason: "none" | "danger" };

/**
 * How close the words must be: "fuzzy" after "press"; "whole" when only a
 * button's full name was said ("Photos and notes"), which then wins over any
 * other reading of the words.
 */
export function pressButton(spoken: string, root: ParentNode = document, match: "fuzzy" | "whole" = "fuzzy"): Pressed {
  const want = words(spoken);
  if (want.length === 0) return { ok: false, reason: "none" };
  const candidates = [...root.querySelectorAll<HTMLElement>("button, a[href], [role=tab], [role=menuitem], summary")].filter(
    (el) =>
      !el.closest("[data-voice-bar]") &&
      !(el as HTMLButtonElement).disabled &&
      el.getAttribute("aria-disabled") !== "true" &&
      el.getClientRects().length > 0,
  );
  let best: { el: HTMLElement; label: string; score: number } | null = null;
  for (const el of candidates) {
    const label = (el.getAttribute("aria-label") || el.innerText || "").trim();
    if (!label) continue;
    const have = words(label);
    if (have.length === 0) continue;
    // Whole words only: "approve Jordan's posts" must not press "App".
    const starts = (long: string[], short: string[]) => short.every((w, i) => long[i] === w);
    const overlap = want.filter((w) => have.includes(w)).length;
    const score = have.join(" ") === want.join(" ") ? 3 : starts(have, want) || starts(want, have) ? 2 : overlap / Math.max(want.length, have.length);
    if (!best || score > best.score) best = { el, label, score };
  }
  // "whole": the button's name as said, or the start of it ("Photos and notes" for "Photos and notes · 12 photos").
  if (!best || best.score < (match === "whole" ? 2 : 0.5) || (match === "whole" && want.length < 2 && best.score < 3)) {
    return { ok: false, reason: "none" };
  }
  if (RISKY.test(best.label)) return { ok: false, reason: "danger" };
  best.el.click();
  return { ok: true, label: best.label };
}

/* ------------------------------------------------------ moving and typing */

/** Scrolls the page: a screenful up or down, or to the top or bottom. */
export function scrollPage(to: "up" | "down" | "top" | "bottom"): void {
  const still = reduceMotion();
  const behavior: ScrollBehavior = still ? "auto" : "smooth";
  // Inside an open sheet or dialog, scroll that instead of the page behind it.
  const sheet = [...document.querySelectorAll<HTMLElement>("[role=dialog] .overflow-y-auto")].find((el) => el.getClientRects().length > 0);
  const target: { scrollBy: Element["scrollBy"]; scrollTo: Element["scrollTo"]; clientHeight: number; scrollHeight: number } =
    sheet ?? pageScroller();
  const step = Math.round(target.clientHeight * 0.75);
  if (to === "up") target.scrollBy({ top: -step, behavior });
  else if (to === "down") target.scrollBy({ top: step, behavior });
  else target.scrollTo({ top: to === "top" ? 0 : target.scrollHeight, behavior });
}

/** Closes whatever is open on top (a sheet, a menu, a dialog), as the Escape key would. */
export function closeTop(): void {
  const event = { key: "Escape", code: "Escape", bubbles: true };
  (document.activeElement ?? document.body).dispatchEvent(new KeyboardEvent("keydown", event));
  window.dispatchEvent(new KeyboardEvent("keydown", event));
}

/** The text box last clicked into, outside the voice bar: where "type …" writes. */
let lastField: HTMLInputElement | HTMLTextAreaElement | null = null;
if (typeof document !== "undefined") {
  document.addEventListener("focusin", (event) => {
    const el = event.target;
    if ((el instanceof HTMLInputElement && ["text", "search", ""].includes(el.type)) || el instanceof HTMLTextAreaElement) {
      if (!el.closest("[data-voice-bar]")) lastField = el;
    }
  });
}

/** Adds the words to the end of the box last clicked into. False when there is none. */
export function typeInto(text: string): boolean {
  const active = document.activeElement;
  const focused =
    (active instanceof HTMLInputElement || active instanceof HTMLTextAreaElement) && !active.closest("[data-voice-bar]") ? active : null;
  const field = focused ?? lastField;
  if (!field || !field.isConnected || field.disabled || field.readOnly) return false;
  const proto = field instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
  const setter = Object.getOwnPropertyDescriptor(proto, "value")?.set;
  const next = field.value && !/\s$/.test(field.value) ? `${field.value} ${text}` : `${field.value}${text}`;
  setter?.call(field, next);
  // React listens for input events, so the box saves as if typed.
  field.dispatchEvent(new Event("input", { bubbles: true }));
  field.focus();
  return true;
}
