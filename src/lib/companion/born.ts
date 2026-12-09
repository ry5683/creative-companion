import { reduceMotion } from "@/lib/access";
import { COMPANION_AT, MOAT_RECT, SQUARE, SQUARE_R, YOU_AT, ideaRect } from "@/lib/mark";

/**
 * The idea-born moment for a change he made: your square and his fly in
 * over what changed, meet, the idea pops between them with a ring, and the
 * changed text develops in like a photo. Ported from the prototype's
 * `born()` (v14), drawn as the real mark (the cut around the overlap, the
 * idea at 86% of it). With less motion the squares stay away and the
 * changed text fades in instead of changing in a blink.
 *
 * `targets` are elements or CSS selectors; the first one on the page is
 * where the squares meet, and every one of them develops in.
 */
export function born(targets: string | Element | (string | Element | null | undefined)[]): void {
  if (typeof document === "undefined") return;
  const still = reduceMotion();
  const list = (Array.isArray(targets) ? targets : [targets])
    .map((t) => (typeof t === "string" ? document.querySelector(t) : t))
    .filter((el): el is Element => !!el)
    .filter((el, i, all) => all.indexOf(el) === i);
  if (!list.length) return;
  if (still) {
    // Less motion: only the words fade in (the cc-dev class, which Less motion turns into a fade).
    for (const el of list) {
      el.classList.remove("cc-dev");
      void (el as HTMLElement).offsetWidth;
      el.classList.add("cc-dev");
      setTimeout(() => el.classList.remove("cc-dev"), 400);
    }
    return;
  }
  for (const el of list) {
    el.classList.remove("cc-dev");
    // Restart the animation when it's still running from the last change.
    void (el as HTMLElement).offsetWidth;
    el.classList.add("cc-dev");
    setTimeout(() => el.classList.remove("cc-dev"), 1150);
  }
  // They meet over the first target you can see (the changed words, else the
  // preview). Nothing on screen: the text still develops, but the squares
  // have nowhere to meet.
  const seen = (b: DOMRect) => b.width + b.height > 0 && b.bottom >= 60 && b.top <= innerHeight - 60;
  // The words he pointed at, as they were just before the fix, come first:
  // that's where you were looking, and his bubble never covers them.
  const hint = meetAt && Date.now() - meetAt.when < 400 ? meetAt.rects.find(seen) : undefined;
  meetAt = null;
  const r = hint ?? list.map((el) => el.getBoundingClientRect()).find(seen);
  if (!r) return;
  const o = document.createElement("div");
  o.className = "cc-born";
  o.setAttribute("aria-hidden", "true");
  o.style.left = `${Math.round(r.left + r.width / 2)}px`;
  o.style.top = `${Math.round(Math.min(Math.max(r.top + Math.min(r.height / 2, 150), 80), innerHeight - 130))}px`;
  bornUntil = Date.now() + BORN_MS;
  o.innerHTML = bornMark();
  document.body.appendChild(o);
  setTimeout(() => o.remove(), 1100);
}

let meetAt: { rects: DOMRect[]; when: number } | null = null;

/**
 * Where the next burst should meet: the words a tip pointed at (a CSS
 * selector), measured before its fix changes them, since a fixed typo's
 * mark is gone after. The first match on screen wins.
 */
export function bornMeetAt(selector: string | null | undefined): void {
  if (!selector || typeof document === "undefined") {
    meetAt = null;
    return;
  }
  let rects: DOMRect[] = [];
  try {
    rects = [...document.querySelectorAll(selector)].map((el) => el.getBoundingClientRect());
  } catch {
    // Not a selector this browser understands: meet over the changed field instead.
  }
  meetAt = rects.length ? { rects, when: Date.now() } : null;
}

/** How long the squares take to meet, pop and fade (the CSS runs 0.95 s). */
const BORN_MS = 1000;
let bornUntil = 0;
/** Between a change landing and its burst starting (bornWatch's short wait). */
let bornPending = 0;

/**
 * How long until the burst on screen is over (0 when none is playing or
 * about to). The next tip waits this long before it scrolls or moves his
 * bubble, so the change can be seen landing.
 */
export function bornLeft(): number {
  return Math.max(0, bornUntil - Date.now(), bornPending - Date.now());
}

/** The words on the page: fields, and the draft text shown until you tap it (`.cc-text`). */
const FIELDS = 'textarea, input:not([type]), input[type=text], [role="textbox"]';
const words = (el: Element) => (el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement ? el.value : (el.textContent ?? ""));

/**
 * Watches the words on the page for a change that is about to land. Call it
 * before the change (or in the same click, before React has re-rendered),
 * then call what it returns once the change is in: the fields whose words
 * changed develop in, the squares meet over the first one you can see, and
 * `spot` (the draft's preview) develops in too, like the prototype's
 * `born([".text", ".prev"])`. When no field changed (a draft that is only
 * shown, not edited, like the reel's captions), it's `spot` alone.
 */
export function bornWatch(spot?: string | Element | null): () => void {
  if (typeof document === "undefined") return () => undefined;
  const before = snapshot();
  return () => {
    // From the moment the change is in, a burst is on its way: hold the page still.
    bornPending = Date.now() + 60;
    setTimeout(() => {
      // By name, not by element: a rewrite can put new fields in place of the old ones.
      const changed = [...snapshot()].filter(([key, [, text]]) => before.has(key) && before.get(key)![1] !== text).map(([, [el]]) => el);
      born([...changed, spot]);
    }, 30);
  };
}

/** Every field's words, keyed by its label and place among fields with the same label. */
function snapshot(): Map<string, [Element, string]> {
  const scope = document.querySelector("main") ?? document.body;
  const seen = new Map<string, number>();
  const out = new Map<string, [Element, string]>();
  for (const el of scope.querySelectorAll(FIELDS)) {
    const name = el.getAttribute("aria-label") ?? el.getAttribute("name") ?? el.getAttribute("placeholder") ?? "";
    const n = seen.get(name) ?? 0;
    seen.set(name, n + 1);
    out.set(`${name}#${n}`, [el, words(el)]);
  }
  return out;
}

/**
 * Born on the next frame, once React has put the changed text on the page.
 * Call it in the same click as the change: the page hasn't re-rendered yet,
 * so it still sees the words as they were.
 */
export function bornSoon(spot: string | Element | null | undefined): void {
  bornWatch(spot)();
}

/**
 * The mark for the burst, in the same 100 x 100 box as everywhere else: your
 * square and his fly in (cc-born-you, cc-born-comp), and when they meet the
 * cut around the overlap opens and the idea pops in it with a ring.
 */
export function bornMark(): string {
  const id = `ccb${Math.random().toString(36).slice(2, 8)}`;
  const sq = (at: { x: number; y: number }, fill: string) =>
    `<rect x="${at.x}" y="${at.y}" width="${SQUARE}" height="${SQUARE}" rx="${SQUARE_R}" fill="${fill}"/>` +
    `<rect x="${at.x}" y="${at.y}" width="${SQUARE}" height="${SQUARE}" rx="${SQUARE_R}" fill="url(#${id}H)"/>`;
  const cut = MOAT_RECT;
  const idea = ideaRect();
  return (
    `<svg viewBox="0 0 100 100" overflow="visible" aria-hidden="true"><defs>` +
    `<linearGradient id="${id}H" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#fff" stop-opacity=".3"/><stop offset=".5" stop-color="#fff" stop-opacity="0"/></linearGradient>` +
    `<mask id="${id}m" maskUnits="userSpaceOnUse" x="-200" y="-200" width="500" height="500"><rect x="-200" y="-200" width="500" height="500" fill="#fff"/>` +
    `<rect class="cc-born-cut" x="${cut.x}" y="${cut.y}" width="${cut.size}" height="${cut.size}" rx="${SQUARE_R}" fill="#000"/></mask></defs>` +
    `<g mask="url(#${id}m)"><g class="cc-born-you">${sq(YOU_AT, "var(--you)")}</g><g class="cc-born-comp">${sq(COMPANION_AT, "var(--comp)")}</g></g>` +
    `<rect class="cc-born-ring" x="${cut.x}" y="${cut.y}" width="${cut.size}" height="${cut.size}" rx="${SQUARE_R}" fill="none" stroke="var(--comp)" stroke-width="3"/>` +
    `<rect class="cc-born-idea" x="${idea.x}" y="${idea.y}" width="${idea.size}" height="${idea.size}" rx="${idea.rx}" fill="var(--ink)"/>` +
    `</svg>`
  );
}
