import { SAMPLE_PHOTOS } from "@/lib/companion/tourSample";

/**
 * How adding photos looks, played by the tour on New shoot instead of a
 * real upload. It's drawn in the app (not a recorded video), so it takes
 * the app's colors, stays tiny, and can never fall out of date:
 *
 * - On a computer: a folder window with the four sample photos opens
 *   beside the drop box, a pointer selects them and drags them over, the
 *   box lights up as they hover, and they drop in.
 * - On a phone: a tap on the box opens a photo picker sheet, the four
 *   photos get ticked one by one, Add is tapped, and the sheet slides away.
 *
 * `onOver` lights the drop box (as a real drag would), `onDrop` adds the
 * sample photos to the page. With less motion asked for, the photos just
 * drop in. Stops early (cleaning up) once `alive()` is false.
 */
export async function playUploadDemo(
  box: HTMLElement,
  options: { alive: () => boolean; reduced: boolean; onOver: (on: boolean) => void; onDrop: () => void },
): Promise<void> {
  const { alive, onOver, onDrop } = options;
  if (options.reduced) {
    onDrop();
    return;
  }
  const root = document.createElement("div");
  root.className = "cc-upload-demo";
  root.setAttribute("aria-hidden", "true");
  document.body.append(root);
  const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
  try {
    const phone = matchMedia("(pointer: coarse)").matches || innerWidth < 700;
    if (phone) await phonePicker(root, box, alive, wait);
    else await folderDrag(root, box, alive, wait, onOver);
  } finally {
    onOver(false);
    if (alive()) onDrop();
    root.remove();
  }
}

type Wait = (ms: number) => Promise<unknown>;

function el(tag: string, className: string, parent: HTMLElement, style: Partial<CSSStyleDeclaration> = {}): HTMLElement {
  const node = document.createElement(tag);
  node.className = className;
  Object.assign(node.style, style);
  parent.append(node);
  return node;
}

function thumb(parent: HTMLElement, src: string, className = "cc-ud-thumb"): HTMLImageElement {
  const img = document.createElement("img");
  img.src = src;
  img.alt = "";
  img.className = className;
  parent.append(img);
  return img;
}

const EASE = "cubic-bezier(.3,.7,.2,1)";

/** The computer: drag four photos from a folder window onto the drop box. */
async function folderDrag(root: HTMLElement, box: HTMLElement, alive: () => boolean, wait: Wait, onOver: (on: boolean) => void) {
  const zone = box.getBoundingClientRect();
  const width = 236;
  // Just below the drop box when there's room (his bubble is usually beside the box), else beside the box.
  const below = innerHeight - zone.bottom > 300;
  const x = below ? Math.max(16, Math.min(innerWidth - width - 16, zone.left + 24)) : Math.min(innerWidth - width - 24, zone.right + 64);
  const y = below ? zone.bottom + 28 : Math.max(96, zone.top - 10);
  const win = el("div", "cc-ud-window", root, { left: `${x}px`, top: `${y}px`, width: `${width}px` });
  const bar = el("div", "cc-ud-bar", win);
  for (let i = 0; i < 3; i++) el("i", "", bar);
  el("span", "", bar).textContent = "Juniper export";
  const grid = el("div", "cc-ud-grid", win);
  const thumbs = SAMPLE_PHOTOS.map((p) => thumb(grid, p.thumb));
  win.animate([{ opacity: 0, transform: "translateY(10px) scale(.96)" }, { opacity: 1, transform: "none" }], { duration: 320, easing: EASE, fill: "both" });
  await wait(700);
  if (!alive()) return;

  // The pointer sweeps a selection box over the four photos.
  const g = grid.getBoundingClientRect();
  const base = { x: g.right + 18, y: g.bottom + 18 };
  const pointer = el("div", "cc-ud-pointer", root, { left: `${base.x}px`, top: `${base.y}px` });
  pointer.innerHTML = '<svg viewBox="0 0 24 24" width="22" height="22"><path d="M4 2l16 10-7 1.6L9.6 21z" fill="#191816" stroke="#fff" stroke-width="1.6" stroke-linejoin="round"/></svg>';
  /** Moves the pointer's tip through `points` (screen coordinates). */
  let at = { x: base.x, y: base.y };
  const glide = (points: { x: number; y: number }[], ms: number, easing = EASE) => {
    const frames = [at, ...points].map((p) => ({ transform: `translate(${p.x - base.x}px,${p.y - base.y}px)` }));
    pointer.animate(frames, { duration: ms, easing, fill: "forwards" });
    at = points[points.length - 1];
    return wait(ms);
  };
  await glide([{ x: g.left - 6, y: g.top - 6 }], 520);
  if (!alive()) return;
  const lasso = el("div", "cc-ud-lasso", root, { left: `${g.left - 6}px`, top: `${g.top - 6}px`, width: "0px", height: "0px" });
  lasso.animate([{ width: "0px", height: "0px" }, { width: `${g.width + 12}px`, height: `${g.height + 12}px` }], { duration: 620, easing: EASE, fill: "forwards" });
  for (const [i, t] of thumbs.entries()) setTimeout(() => t.setAttribute("data-on", ""), 160 + i * 110);
  await glide([{ x: g.right + 6, y: g.bottom + 6 }], 620);
  await wait(140);
  lasso.remove();
  if (!alive()) return;

  // They're picked up as a fanned stack and carried to the drop box.
  const start = { x: g.left + g.width / 2, y: g.top + g.height / 2 };
  const stack = el("div", "cc-ud-stack", root, { left: `${start.x - 36}px`, top: `${start.y - 36}px` });
  SAMPLE_PHOTOS.forEach((p, i) => {
    const t = thumb(stack, p.thumb, "cc-ud-card");
    t.style.transform = `rotate(${(i - 1.5) * 7}deg) translate(${(i - 1.5) * 4}px, 0)`;
  });
  thumbs.forEach((t) => (t.style.opacity = "0.35"));
  const end = { x: zone.left + zone.width / 2, y: zone.top + zone.height / 2 };
  const mid = { x: (start.x + end.x) / 2, y: Math.min(start.y, end.y) - 60 };
  stack.animate(
    [start, mid, end].map((p) => ({ transform: `translate(${p.x - start.x}px,${p.y - start.y}px)` })),
    { duration: 1150, easing: "ease-in-out", fill: "forwards" },
  );
  void glide([start, mid, end].map((p) => ({ x: p.x + 20, y: p.y + 20 })), 1150, "ease-in-out");
  setTimeout(() => alive() && onOver(true), 800);
  await wait(1150 + 380);
  if (!alive()) return;

  // Let go: the stack sinks into the box, the window closes.
  stack.animate([{ opacity: 1, scale: "1" }, { opacity: 0, scale: ".55" }], { duration: 260, easing: "ease-in", fill: "forwards" });
  win.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 300, fill: "forwards" });
  pointer.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 300, fill: "forwards" });
  await wait(280);
}

/** The phone: tap the box, tick four photos in the picker, tap Add. */
async function phonePicker(root: HTMLElement, box: HTMLElement, alive: () => boolean, wait: Wait) {
  const ripple = (target: Element) => {
    const r = target.getBoundingClientRect();
    el("div", "cc-tap-ripple", root, { left: `${r.left + r.width / 2}px`, top: `${r.top + r.height / 2}px` });
  };
  ripple(box);
  await wait(450);
  if (!alive()) return;
  const sheet = el("div", "cc-ud-sheet", root);
  const head = el("div", "cc-ud-sheet-head", sheet);
  el("span", "", head).textContent = "Cancel";
  el("b", "", head).textContent = "Photos";
  const add = el("span", "cc-ud-add", head);
  add.textContent = "Add";
  const grid = el("div", "cc-ud-sheet-grid", sheet);
  const cells = SAMPLE_PHOTOS.map((p) => {
    const cell = el("div", "cc-ud-cell", grid);
    thumb(cell, p.thumb, "cc-ud-card");
    return cell;
  });
  // A few blank tiles behind them, like the rest of a photo library.
  for (let i = 0; i < 4; i++) el("div", "cc-ud-cell cc-ud-blank", grid);
  sheet.animate([{ transform: "translateY(100%)" }, { transform: "none" }], { duration: 380, easing: EASE, fill: "both" });
  await wait(700);
  for (const [i, cell] of cells.entries()) {
    if (!alive()) return;
    ripple(cell);
    cell.setAttribute("data-on", "");
    add.textContent = `Add (${i + 1})`;
    await wait(380);
  }
  await wait(300);
  if (!alive()) return;
  ripple(add);
  await wait(320);
  sheet.animate([{ transform: "none" }, { transform: "translateY(100%)" }], { duration: 320, easing: "ease-in", fill: "forwards" });
  await wait(320);
}
