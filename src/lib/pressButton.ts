/**
 * "Press Looks good": finds the button on screen whose name best matches
 * what was said, and presses it, so anything a tap can do, voice can too.
 * Never presses buttons that delete or remove: those need a real tap.
 * Browser only.
 */

const DANGER = /\b(delete|remove|sign out|forget|clear|discard)\b/i;

const words = (s: string) =>
  s
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s]/gu, " ")
    .split(/\s+/)
    .filter((w) => w && !["the", "a", "an", "button", "my"].includes(w));

export type Pressed = { ok: true; label: string } | { ok: false; reason: "none" | "danger" };

export function pressButton(spoken: string, root: ParentNode = document): Pressed {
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
    const joined = have.join(" ");
    const said = want.join(" ");
    const overlap = want.filter((w) => have.includes(w)).length;
    const score = joined === said ? 3 : joined.startsWith(said) || said.startsWith(joined) ? 2 : overlap / Math.max(want.length, have.length);
    if (!best || score > best.score) best = { el, label, score };
  }
  if (!best || best.score < 0.5) return { ok: false, reason: "none" };
  if (DANGER.test(best.label)) return { ok: false, reason: "danger" };
  best.el.click();
  return { ok: true, label: best.label };
}
