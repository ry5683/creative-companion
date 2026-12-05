/**
 * The idea-born moment for a change he made: your square and his fly in
 * over what changed, meet, the idea pops between them with a ring, and the
 * changed text develops in like a photo. Ported from the prototype's
 * `born()` (v14). Nothing happens with reduced motion.
 *
 * `targets` are elements or CSS selectors; the first one on the page is
 * where the squares meet, and every one of them develops in.
 */
export function born(targets: string | Element | (string | Element | null | undefined)[]): void {
  if (typeof document === "undefined") return;
  if (matchMedia("(prefers-reduced-motion: reduce)").matches) return;
  const list = (Array.isArray(targets) ? targets : [targets])
    .map((t) => (typeof t === "string" ? document.querySelector(t) : t))
    .filter((el): el is Element => !!el)
    .filter((el, i, all) => all.indexOf(el) === i);
  if (!list.length) return;
  for (const el of list) {
    el.classList.remove("cc-dev");
    // Restart the animation when it's still running from the last change.
    void (el as HTMLElement).offsetWidth;
    el.classList.add("cc-dev");
    setTimeout(() => el.classList.remove("cc-dev"), 1150);
  }
  const r = list[0].getBoundingClientRect();
  // Off screen: the text still develops, but the squares have nowhere to meet.
  if (r.bottom < 60 || r.top > innerHeight - 60) return;
  const o = document.createElement("div");
  o.className = "cc-born";
  o.setAttribute("aria-hidden", "true");
  o.style.left = `${Math.round(r.left + r.width / 2)}px`;
  o.style.top = `${Math.round(Math.min(Math.max(r.top + Math.min(r.height / 2, 150), 80), innerHeight - 130))}px`;
  o.innerHTML = '<i class="cc-born-you"></i><i class="cc-born-comp"></i><i class="cc-born-ring"></i><i class="cc-born-idea"></i>';
  document.body.appendChild(o);
  setTimeout(() => o.remove(), 1100);
}

/** Born on the next frame, once React has put the changed text on the page. */
export function bornSoon(targets: Parameters<typeof born>[0]): void {
  if (typeof window === "undefined") return;
  setTimeout(() => born(targets), 30);
}
