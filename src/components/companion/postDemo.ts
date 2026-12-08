import { SAMPLE_PHOTOS } from "@/lib/companion/tourSample";
import { BRAND_PATHS } from "../platformIcons";

/**
 * How posting to Instagram looks, played by the tour on the sample shoot
 * instead of a real post. Like the upload demo (uploadDemo.ts) it's drawn
 * in the app, so it takes the app's colors and never falls out of date.
 * Nothing is posted and no share sheet really opens.
 *
 * - On a computer (`anchor` is the QR code on the page): a phone slides in
 *   beside the code, its camera finds the code, the link is tapped, the post
 *   opens on the phone, Post to Instagram is tapped, the share sheet comes
 *   up, Instagram is picked, the caption is pasted and the post is shared.
 * - On a phone (`anchor` is the Post to Instagram button): the button is
 *   tapped, the share sheet comes up over the page, and the rest is the same.
 *
 * A line above the screen says each step as it happens. Stops early
 * (cleaning up) once `alive()` is false.
 */
export async function playPostDemo(
  anchor: HTMLElement,
  options: { alive: () => boolean; phone: boolean; caption: string },
): Promise<void> {
  const { alive, phone, caption } = options;
  const root = document.createElement("div");
  root.className = "cc-post-demo";
  root.setAttribute("aria-hidden", "true");
  document.body.append(root);
  const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
  const ripple = (target: Element) => {
    const r = target.getBoundingClientRect();
    el("div", "cc-tap-ripple cc-pd-ripple", root, { left: `${r.left + r.width / 2}px`, top: `${r.top + r.height / 2}px` });
  };
  try {
    const stage = phone ? phoneStage(root) : computerStage(root, anchor);
    const say = (text: string) => {
      stage.label.textContent = text;
      stage.label.animate([{ opacity: 0, transform: "translateY(4px)" }, { opacity: 1, transform: "none" }], { duration: 260, fill: "both" });
    };
    const steps = demoSteps(stage.screen, caption, ripple, say, wait, alive);
    if (phone) {
      // The real Post button: tapped, and the share sheet comes up over the page.
      say("1. Tap Post to Instagram");
      await wait(1100);
      if (!alive()) return;
      ripple(anchor);
      await wait(500);
    } else {
      await stage.enter();
      if (!alive()) return;
      if (!(await steps.scan(anchor))) return;
      if (!(await steps.kit())) return;
    }
    if (!(await steps.share(phone ? 2 : 3))) return;
    if (!(await steps.instagram(phone ? 3 : 4))) return;
    await wait(1600);
    if (!alive()) return;
    await stage.leave();
  } finally {
    root.remove();
  }
}

type Wait = (ms: number) => Promise<unknown>;
type Stage = { screen: HTMLElement; label: HTMLElement; enter: () => Promise<void>; leave: () => Promise<void> };

const EASE = "cubic-bezier(.3,.7,.2,1)";

function el(tag: string, className: string, parent: HTMLElement, style: Partial<CSSStyleDeclaration> = {}): HTMLElement {
  const node = document.createElement(tag);
  node.className = className;
  Object.assign(node.style, style);
  parent.append(node);
  return node;
}

function img(parent: HTMLElement, src: string, className: string): HTMLImageElement {
  const node = document.createElement("img");
  node.src = src;
  node.alt = "";
  node.className = className;
  parent.append(node);
  return node;
}

/** Instagram's mark, white on its gradient tile. */
function instagramTile(parent: HTMLElement, className = "cc-pd-ig"): HTMLElement {
  const tile = el("span", className, parent);
  tile.innerHTML = `<svg viewBox="0 0 24 24" width="58%" height="58%"><path d="${BRAND_PATHS.instagram}" fill="#fff"/></svg>`;
  return tile;
}

/** On a computer: a phone that slides in beside the QR code, with the step line above it. */
function computerStage(root: HTMLElement, qr: HTMLElement): Stage {
  const r = qr.getBoundingClientRect();
  const width = 210;
  const height = 430;
  // Never over the code it scans: past his bubble when there's room (so his words stay readable),
  // else past the code's panel, else just right of the code.
  const panel = (qr.closest("[data-post-qr]") ?? qr).getBoundingClientRect();
  const bubble = [...document.querySelectorAll(".cc-bubble[data-on] .cc-bubble-card, .cc-tour-guide[data-landed] .cc-bubble-card")]
    .map((b) => b.getBoundingClientRect())
    .find((b) => b.width > 0);
  const fits = (x: number) => x >= 8 && x + width <= innerWidth - 8;
  const options = [bubble && bubble.left >= panel.right - 4 ? bubble.right + 32 : null, panel.right + 32, r.right + 16].filter(
    (x): x is number => x !== null,
  );
  const x = options.find(fits) ?? Math.max(8, innerWidth - width - 8);
  const right = x > r.left;
  const y = Math.max(76, Math.min(innerHeight - height - 24, r.top + r.height / 2 - height / 2));
  const wrap = el("div", "cc-pd-device", root, { left: `${x}px`, top: `${y}px`, width: `${width}px` });
  const label = el("p", "cc-pd-label", wrap);
  const body = el("div", "cc-pd-phone", wrap, { height: `${height}px` });
  const screen = el("div", "cc-pd-screen", body);
  return {
    screen,
    label,
    enter: async () => {
      await wrap.animate([{ opacity: 0, transform: `translateX(${right ? 40 : -40}px)` }, { opacity: 1, transform: "none" }], {
        duration: 450,
        easing: EASE,
        fill: "both",
      }).finished;
    },
    leave: async () => {
      await wrap.animate([{ opacity: 1 }, { opacity: 0, transform: "translateY(12px)" }], { duration: 360, easing: "ease-in", fill: "forwards" }).finished;
    },
  };
}

/** On a phone: the phone is the screen itself, with the step line at the top. */
function phoneStage(root: HTMLElement): Stage {
  const screen = el("div", "cc-pd-screen cc-pd-full", root);
  const label = el("p", "cc-pd-label cc-pd-label-top", root);
  return {
    screen,
    label,
    enter: async () => undefined,
    leave: async () => {
      await root.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 360, fill: "forwards" }).finished;
    },
  };
}

/** The steps on the phone's screen, each returning false when the tour moved on. */
function demoSteps(
  screen: HTMLElement,
  caption: string,
  ripple: (target: Element) => void,
  say: (text: string) => void,
  wait: Wait,
  alive: () => boolean,
) {
  /** A new page on the phone's screen, sliding over the last one. */
  const view = (className: string) => {
    const v = el("div", `cc-pd-view ${className}`, screen);
    v.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 300, fill: "both" });
    return v;
  };
  const short = caption.replace(/\s+/g, " ").trim();

  return {
    /** The camera finds the code and offers the link; the link is tapped. */
    scan: async (qr: HTMLElement) => {
      say("1. Point your phone's camera at the code");
      const cam = view("cc-pd-camera");
      const finder = el("div", "cc-pd-finder", cam);
      const code = el("div", "cc-pd-code", finder);
      const svg = qr.querySelector("svg");
      if (svg) code.append(svg.cloneNode(true));
      for (const corner of ["tl", "tr", "bl", "br"]) el("i", `cc-pd-corner cc-pd-${corner}`, finder);
      code.animate([{ transform: "scale(.7) rotate(-6deg)", opacity: 0.4 }, { transform: "none", opacity: 1 }], { duration: 900, easing: EASE, fill: "both" });
      await wait(1300);
      if (!alive()) return false;
      say("2. Tap the link that pops up");
      const pill = el("div", "cc-pd-pill", cam);
      el("b", "", pill).textContent = "Open in Safari";
      el("span", "", pill).textContent = location.host || "creative-companion.app";
      pill.animate([{ transform: "translateY(10px)", opacity: 0 }, { transform: "none", opacity: 1 }], { duration: 300, easing: EASE, fill: "both" });
      await wait(1300);
      if (!alive()) return false;
      ripple(pill);
      await wait(450);
      return alive();
    },

    /** The post opens on the phone, and Post to Instagram is tapped. */
    kit: async () => {
      const kit = view("cc-pd-kit");
      el("p", "cc-pd-small", kit).textContent = "Your post";
      img(kit, SAMPLE_PHOTOS[0].thumb, "cc-pd-photo");
      el("p", "cc-pd-caption", kit).textContent = short;
      const button = el("div", "cc-pd-button", kit);
      instagramTile(button, "cc-pd-ig cc-pd-ig-small");
      el("span", "", button).textContent = "Post to Instagram";
      await wait(1400);
      if (!alive()) return false;
      say("3. Tap Post to Instagram");
      await wait(1300);
      if (!alive()) return false;
      ripple(button);
      await wait(400);
      return alive();
    },

    /** The share sheet comes up with the photos, and Instagram is picked. */
    share: async (n: number) => {
      say(`${n}. Pick Instagram from the share menu`);
      const shade = el("div", "cc-pd-shade", screen);
      shade.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 300, fill: "both" });
      const sheet = el("div", "cc-pd-sheet", screen);
      const top = el("div", "cc-pd-sheet-top", sheet);
      img(top, SAMPLE_PHOTOS[0].thumb, "cc-pd-mini");
      el("span", "", top).textContent = `${SAMPLE_PHOTOS.length} photos`;
      const apps = el("div", "cc-pd-apps", sheet);
      const ig = el("div", "cc-pd-app", apps);
      instagramTile(ig);
      el("span", "", ig).textContent = "Instagram";
      // Other apps, left plain: only Instagram's mark is shown, never letters for the rest.
      for (const [name, color] of [
        ["Messages", "#34c759"],
        ["Mail", "#1e88e5"],
        ["More", "color-mix(in srgb, currentColor 18%, transparent)"],
      ]) {
        const app = el("div", "cc-pd-app", apps);
        el("span", "cc-pd-tile", app, { background: color });
        el("span", "", app).textContent = name;
      }
      sheet.animate([{ transform: "translateY(100%)" }, { transform: "none" }], { duration: 380, easing: EASE, fill: "both" });
      await wait(1500);
      if (!alive()) return false;
      ripple(ig.firstElementChild!);
      await wait(450);
      sheet.animate([{ transform: "none" }, { transform: "translateY(100%)" }], { duration: 300, easing: "ease-in", fill: "forwards" });
      shade.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 300, fill: "forwards" });
      await wait(250);
      return alive();
    },

    /** Instagram opens with the photos: the caption is pasted, and Share is tapped. */
    instagram: async (n: number) => {
      const app = view("cc-pd-insta");
      const bar = el("div", "cc-pd-insta-bar", app);
      el("span", "", bar).textContent = "‹";
      el("b", "", bar).textContent = "New post";
      const share = el("span", "cc-pd-share", bar);
      share.textContent = "Share";
      img(app, SAMPLE_PHOTOS[0].thumb, "cc-pd-photo cc-pd-photo-wide");
      const dots = el("div", "cc-pd-dots", app);
      SAMPLE_PHOTOS.forEach((_, i) => el("i", i === 0 ? "cc-pd-on" : "", dots));
      const box = el("div", "cc-pd-write", app);
      box.textContent = "Write a caption…";
      await wait(900);
      if (!alive()) return false;
      say(`${n}. Paste the caption, then tap Share`);
      await wait(1000);
      if (!alive()) return false;
      ripple(box);
      const paste = el("div", "cc-pd-paste", app);
      paste.textContent = "Paste";
      const b = box.getBoundingClientRect();
      const a = app.getBoundingClientRect();
      Object.assign(paste.style, { left: `${b.left - a.left + 12}px`, top: `${b.top - a.top - 30}px` });
      paste.animate([{ opacity: 0, transform: "scale(.8)" }, { opacity: 1, transform: "none" }], { duration: 220, fill: "both" });
      await wait(900);
      if (!alive()) return false;
      ripple(paste);
      await wait(250);
      paste.remove();
      box.textContent = short;
      box.setAttribute("data-filled", "");
      await wait(1500);
      if (!alive()) return false;
      ripple(share);
      await wait(400);
      const done = view("cc-pd-done");
      const check = el("div", "cc-pd-check", done);
      check.textContent = "✓";
      el("p", "", done).textContent = "Shared to Instagram";
      check.animate([{ transform: "scale(.4)" }, { transform: "scale(1.12)" }, { transform: "none" }], { duration: 480, easing: EASE, fill: "both" });
      say("Done! That's how every post goes up.");
      return alive();
    },
  };
}
