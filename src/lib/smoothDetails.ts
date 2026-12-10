import { LESS_FADE_MS, reduceMotion } from "./access";

/**
 * Every <details> in the app opens and closes smoothly: its height glides
 * between the label alone and the whole thing, so what sits below slides
 * instead of jumping. With Less motion its contents fade instead. A
 * <details data-instant> keeps the browser's own instant toggle.
 *
 * One click listener for the whole document (installed by SmoothDetails in
 * the root layout), so plain <details> markup anywhere gets it for free.
 */
export function smoothDetails(): () => void {
  const onClick = (event: MouseEvent) => {
    if (event.defaultPrevented || event.button !== 0) return;
    const target = event.target as Element | null;
    const summary = target?.closest?.("summary");
    const details = summary?.parentElement;
    if (!summary || !(details instanceof HTMLDetailsElement) || details.hasAttribute("data-instant")) return;
    // A link or button inside the label does its own thing.
    const control = target?.closest("a, button, input, select, textarea");
    if (control && summary.contains(control)) return;
    event.preventDefault();
    toggle(details, summary);
  };
  document.addEventListener("click", onClick);
  return () => document.removeEventListener("click", onClick);
}

const running = new WeakMap<HTMLDetailsElement, { animation: Animation; opening: boolean }>();

function toggle(details: HTMLDetailsElement, summary: HTMLElement) {
  const now = running.get(details);
  // Tapped again mid-way: turn around from wherever it is.
  const opening = now ? !now.opening : !details.open;
  const from = details.getBoundingClientRect().height;
  now?.animation.cancel();
  const body = [...details.children].filter((child) => child !== summary);

  if (reduceMotion()) {
    if (opening) {
      details.open = true;
      body.forEach((child) => child.animate({ opacity: [0, 1] }, { duration: LESS_FADE_MS, easing: "ease" }));
      return;
    }
    const fades = body.map((child) => child.animate({ opacity: [1, 0] }, { duration: LESS_FADE_MS, easing: "ease", fill: "forwards" }));
    const last = fades[0];
    if (!last) details.open = false;
    else
      last.onfinish = () => {
        details.open = false;
        fades.forEach((fade) => fade.cancel());
      };
    return;
  }

  if (opening) details.open = true;
  const style = getComputedStyle(details);
  const frame =
    parseFloat(style.paddingTop) + parseFloat(style.paddingBottom) + parseFloat(style.borderTopWidth) + parseFloat(style.borderBottomWidth);
  const to = opening ? details.getBoundingClientRect().height : summary.getBoundingClientRect().height + frame;
  if (Math.abs(to - from) < 1) {
    if (!opening) details.open = false;
    return;
  }
  details.style.overflow = "clip";
  const animation = details.animate(
    { height: [`${from}px`, `${to}px`] },
    { duration: Math.min(480, 260 + Math.abs(to - from) / 3), easing: "cubic-bezier(0.22, 1, 0.36, 1)" },
  );
  running.set(details, { animation, opening });
  const done = () => {
    if (running.get(details)?.animation !== animation) return;
    running.delete(details);
    details.style.overflow = "";
  };
  animation.onfinish = () => {
    if (!opening) details.open = false;
    done();
  };
  animation.oncancel = done;
}
