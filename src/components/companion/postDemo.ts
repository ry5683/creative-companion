import { SAMPLE_PHOTOS } from "@/lib/companion/tourSample";
import { BRAND_PATHS } from "../platformIcons";

/**
 * How posting to Instagram looks, played by the tour on the sample shoot
 * instead of a real post. Everything else on screen goes dark and an
 * iPhone, drawn in the app, sits in the middle and walks through the whole
 * flow the way the photographer will see it on their own phone. Nothing is
 * posted and no real share sheet opens.
 *
 * 1. (Computer only.) Your computer shows a QR code, beside the phone. The
 *    phone's camera finds the code and the link pops up; a tap opens the post.
 * 2. The post, ready on the phone, with Post to Instagram. A tap copies the
 *    caption and opens the share sheet.
 * 3. The share sheet: Instagram is picked, then Feed.
 * 4. Instagram's editor: Next.
 * 5. New post: the caption is pasted, Share.
 * 6. The feed, with the post going up.
 *
 * A line above the phone says each step as it happens. A Skip button ends
 * the demo early. Stops early (cleaning up) once `alive()` is false.
 */
export async function playPostDemo(
  qr: HTMLElement | null,
  options: { alive: () => boolean; phone: boolean; caption: string },
): Promise<void> {
  const { phone, caption } = options;
  let skipped = false;
  const alive = () => !skipped && options.alive();
  const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

  const stage = el("div", "cc-ip-stage", document.body);
  stage.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 350, fill: "both" });
  const label = el("p", "cc-ip-label", stage);
  label.setAttribute("aria-live", "polite");
  const row = el("div", "cc-ip-row", stage);
  row.setAttribute("aria-hidden", "true");
  const skip = el("button", "cc-ip-skip", stage) as HTMLButtonElement;
  skip.type = "button";
  skip.textContent = "Skip";
  skip.onclick = () => void (skipped = true);

  // The computer's side: the code it shows, beside the phone.
  let code: HTMLElement | null = null;
  if (!phone && qr) {
    const desk = el("div", "cc-ip-desk", row);
    el("p", "cc-ip-desk-title", desk).textContent = "On your computer";
    code = el("div", "cc-ip-code", desk);
    const svg = qr.querySelector("svg");
    if (svg) code.append(svg.cloneNode(true));
    el("p", "cc-ip-desk-text", desk).textContent = "Post to Instagram shows this code.";
  }
  const device = new Phone(row);
  // As big as fits: the label above and a little air around it.
  const fit = Math.min(1, (innerHeight - 130) / Phone.H, (innerWidth - (code ? 300 : 32)) / Phone.W);
  device.setScale(Math.max(0.55, fit));

  const say = (text: string) => {
    label.textContent = text;
    label.animate([{ opacity: 0, transform: "translateY(4px)" }, { opacity: 1, transform: "none" }], { duration: 260, fill: "both" });
  };
  const short = caption.replace(/\s+/g, " ").trim() || "Slow Saturday at Juniper.";
  const steps: (() => Promise<boolean>)[] = [];
  let n = 0;
  const step = (text: string) => say(`${++n}. ${text}`);

  if (!phone) {
    steps.push(async () => {
      step("Open your phone's camera and point the camera at the code");
      const cam = device.view("cc-ip-camera", true);
      const finder = el("div", "cc-ip-finder", cam);
      const shot = el("div", "cc-ip-shot", finder);
      const svg = qr?.querySelector("svg");
      if (svg) shot.append(svg.cloneNode(true));
      shot.animate([{ transform: "scale(.6) rotate(-8deg)", filter: "blur(3px)" }, { transform: "none", filter: "none" }], {
        duration: 1100,
        easing: EASE,
        fill: "both",
      });
      for (const corner of ["tl", "tr", "bl", "br"]) el("i", `cc-ip-corner cc-ip-${corner}`, finder);
      const modes = el("div", "cc-ip-modes", cam);
      for (const m of ["VIDEO", "PHOTO", "PORTRAIT"]) el("span", m === "PHOTO" ? "cc-ip-on" : "", modes).textContent = m;
      el("div", "cc-ip-shutter", cam);
      code?.animate([{ boxShadow: "0 0 0 0 #ffd60a" }, { boxShadow: "0 0 0 6px #ffd60a" }, { boxShadow: "0 0 0 0 #ffd60a" }], { duration: 1200, iterations: 2 });
      await wait(1700);
      if (!alive()) return false;
      step("Tap the link that pops up");
      const pill = el("div", "cc-ip-pill", cam);
      el("i", "", pill);
      el("span", "", pill).textContent = location.host || "creative-companion.app";
      pill.animate([{ transform: "translateY(8px)", opacity: 0 }, { transform: "none", opacity: 1 }], { duration: 300, easing: EASE, fill: "both" });
      await wait(1500);
      if (!alive()) return false;
      await device.tap(pill);
      return alive();
    });
  }

  steps.push(async () => {
    step(phone ? "On your post, tap “Post to Instagram”" : "Your post opens on the phone. Tap “Post to Instagram”");
    const page = device.view("cc-ip-kit");
    el("p", "cc-ip-kit-title", page).textContent = "Your post";
    img(page, SAMPLE_PHOTOS[0].thumb, "cc-ip-kit-photo");
    const dots = el("div", "cc-ip-dots", page);
    SAMPLE_PHOTOS.forEach((_, i) => el("i", i === 0 ? "cc-ip-on" : "", dots));
    el("p", "cc-ip-kit-caption", page).textContent = short;
    const button = el("div", "cc-ip-kit-button", page);
    el("span", "", button).textContent = "Post to Instagram";
    const bar = el("div", "cc-ip-safari", page);
    el("span", "", bar).textContent = location.host || "creative-companion.app";
    await wait(1800);
    if (!alive()) return false;
    await device.tap(button);
    const toast = el("div", "cc-ip-toast", page);
    toast.textContent = "Caption copied";
    toast.animate([{ opacity: 0, transform: "translate(-50%, 6px)" }, { opacity: 1, transform: "translate(-50%, 0)" }], { duration: 220, fill: "both" });
    await wait(1000);
    return alive();
  });

  steps.push(async () => {
    step("Pick “Instagram”, then “Feed”");
    const shade = device.overlay("cc-ip-shade");
    shade.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 280, fill: "both" });
    const sheet = device.overlay("cc-ip-sheet");
    const head = el("div", "cc-ip-sheet-head", sheet);
    const stack = el("div", "cc-ip-stack", head);
    SAMPLE_PHOTOS.slice(0, 3).forEach((p, i) => {
      const t = img(stack, p.thumb, "cc-ip-stack-img");
      t.style.transform = `rotate(${(i - 1) * 6}deg)`;
    });
    const words = el("div", "cc-ip-sheet-words", head);
    el("b", "", words).textContent = `${SAMPLE_PHOTOS.length} Photos`;
    el("span", "", words).textContent = "Options ›";
    const apps = el("div", "cc-ip-apps", sheet);
    const pick = el("div", "cc-ip-app", apps);
    igMark(pick, "cc-ip-ig");
    el("span", "", pick).textContent = "Instagram";
    // Only Instagram's mark is drawn; the other apps are plain tiles, never letters.
    for (const [name, color] of [
      ["AirDrop", "#1e88e5"],
      ["Messages", "#34c759"],
      ["Mail", "#2f80ed"],
    ]) {
      const app = el("div", "cc-ip-app", apps);
      el("span", "cc-ip-tile", app, { background: color });
      el("span", "", app).textContent = name;
    }
    const list = el("div", "cc-ip-actions", sheet);
    for (const action of ["Copy", `Save ${SAMPLE_PHOTOS.length} Images`, "Add to Shared Album"]) el("span", "", list).textContent = action;
    sheet.animate([{ transform: "translateY(100%)" }, { transform: "none" }], { duration: 380, easing: EASE, fill: "both" });
    await wait(1600);
    if (!alive()) return false;
    await device.tap(pick.firstElementChild as HTMLElement);
    sheet.animate([{ transform: "none" }, { transform: "translateY(100%)" }], { duration: 300, easing: "ease-in", fill: "forwards" });
    await wait(320);
    sheet.remove();
    // Instagram asks where the post goes: Feed.
    const where = device.overlay("cc-ip-sheet cc-ip-where");
    el("b", "cc-ip-where-title", where).textContent = "Share to";
    const feed = el("div", "cc-ip-where-row", where);
    el("span", "", feed).textContent = "Feed";
    for (const other of ["Story", "Message"]) el("div", "cc-ip-where-row cc-ip-where-plain", where).textContent = other;
    where.animate([{ transform: "translateY(100%)" }, { transform: "none" }], { duration: 340, easing: EASE, fill: "both" });
    await wait(1200);
    if (!alive()) return false;
    await device.tap(feed);
    where.remove();
    shade.remove();
    return alive();
  });

  steps.push(async () => {
    step("Instagram opens with your photos. Tap “Next”");
    const edit = device.view("cc-ip-edit", true);
    const top = el("div", "cc-ip-edit-top", edit);
    el("span", "", top).textContent = "✕";
    const next = el("b", "cc-ip-blue", top);
    next.textContent = "Next";
    img(edit, SAMPLE_PHOTOS[0].thumb, "cc-ip-edit-photo");
    const strip = el("div", "cc-ip-strip", edit);
    SAMPLE_PHOTOS.forEach((p, i) => img(strip, p.thumb, i === 0 ? "cc-ip-on" : ""));
    const tabs = el("div", "cc-ip-edit-tabs", edit);
    el("span", "cc-ip-on", tabs).textContent = "Filter";
    el("span", "", tabs).textContent = "Edit";
    await wait(1700);
    if (!alive()) return false;
    await device.tap(next);
    return alive();
  });

  steps.push(async () => {
    step("“Paste” the caption I copied, then tap “Share”");
    const post = device.view("cc-ip-new");
    const top = el("div", "cc-ip-new-top", post);
    el("span", "", top).textContent = "‹";
    el("b", "", top).textContent = "New post";
    el("span", "", top);
    const thumbs = el("div", "cc-ip-new-thumbs", post);
    SAMPLE_PHOTOS.forEach((p) => img(thumbs, p.thumb, ""));
    const field = el("div", "cc-ip-field", post);
    field.textContent = "Add a caption…";
    for (const item of ["Tag people", "Add location", "Add music"]) el("div", "cc-ip-row-item", post).textContent = item;
    const share = el("div", "cc-ip-share", post);
    share.textContent = "Share";
    await wait(1200);
    if (!alive()) return false;
    await device.tap(field, true);
    const paste = el("div", "cc-ip-paste", post);
    paste.textContent = "Paste";
    paste.style.top = `${field.offsetTop - 30}px`;
    paste.animate([{ opacity: 0, transform: "scale(.8)" }, { opacity: 1, transform: "none" }], { duration: 200, fill: "both" });
    await wait(800);
    if (!alive()) return false;
    await device.tap(paste);
    paste.remove();
    field.textContent = short;
    field.setAttribute("data-filled", "");
    await wait(1600);
    if (!alive()) return false;
    await device.tap(share);
    return alive();
  });

  steps.push(async () => {
    say("Done! Your post is going up on Instagram.");
    const feed = device.view("cc-ip-feed");
    const top = el("div", "cc-ip-feed-top", feed);
    el("b", "", top).textContent = "Home";
    const posting = el("div", "cc-ip-posting", feed);
    img(posting, SAMPLE_PHOTOS[0].thumb, "");
    const state = el("span", "", posting);
    state.textContent = "Posting…";
    const line = el("i", "cc-ip-progress", posting);
    line.animate([{ transform: "scaleX(0)" }, { transform: "scaleX(1)" }], { duration: 1600, easing: "ease-out", fill: "both" });
    const head = el("div", "cc-ip-post-head", feed);
    el("span", "cc-ip-avatar", head);
    el("b", "", head).textContent = "yourstudio";
    const photo = img(feed, SAMPLE_PHOTOS[0].thumb, "cc-ip-post-photo");
    const icons = el("div", "cc-ip-icons", feed);
    icons.innerHTML = ICONS;
    const words = el("p", "cc-ip-post-caption", feed);
    el("b", "", words).textContent = "yourstudio ";
    words.append(short);
    for (const part of [head, photo, icons, words]) part.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 400, delay: 1500, fill: "both" });
    await wait(1700);
    state.textContent = "Shared ✓";
    await wait(2300);
    return alive();
  });

  try {
    await wait(400);
    for (const run of steps) {
      if (!alive() || !(await run())) break;
    }
  } finally {
    await stage
      .animate([{ opacity: 1 }, { opacity: 0 }], { duration: 300, fill: "forwards" })
      .finished.catch(() => undefined);
    stage.remove();
  }
}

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

/**
 * Instagram's glyph in the share sheet, in plain black on a white tile.
 * Instagram's rules allow the glyph in any one solid color, never a homemade
 * gradient, and never smaller than 29px, so the demo shows it only here (where
 * it's 30px) and lets words name Instagram everywhere else.
 */
function igMark(parent: HTMLElement, className: string): HTMLElement {
  const tile = el("span", className, parent);
  tile.innerHTML = `<svg viewBox="0 0 24 24" width="58%" height="58%"><path d="${BRAND_PATHS.instagram}" fill="#000"/></svg>`;
  return tile;
}

/** Heart, comment, send and save, as on a feed post. */
const ICONS = `<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"><path d="M12 20s-7-4.4-7-10a4 4 0 0 1 7-2.6A4 4 0 0 1 19 10c0 5.6-7 10-7 10z"/></svg><svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"><path d="M20 12a8 8 0 1 1-3.2-6.4A8 8 0 0 1 20 12zm0 0 1 7-5-2"/></svg><svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"><path d="M21 4 3 11l7 3 3 7z"/></svg><svg class="cc-ip-save" viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"><path d="M6 3h12v18l-6-5-6 5z"/></svg>`;

/** The drawn iPhone: a frame, the island, the status bar, a screen that shows one view at a time, and a finger that taps. */
class Phone {
  static W = 290;
  static H = 600;
  private frame: HTMLElement;
  private screen: HTMLElement;
  private status: HTMLElement;
  private finger: HTMLElement;
  private scale = 1;
  private at = { x: Phone.W / 2, y: Phone.H + 40 };

  constructor(parent: HTMLElement) {
    const holder = el("div", "cc-ip-holder", parent);
    this.frame = el("div", "cc-ip", holder);
    el("i", "cc-ip-btn cc-ip-btn-a", this.frame);
    el("i", "cc-ip-btn cc-ip-btn-b", this.frame);
    el("i", "cc-ip-btn cc-ip-btn-c", this.frame);
    this.screen = el("div", "cc-ip-screen", this.frame);
    this.status = el("div", "cc-ip-status", this.screen);
    el("span", "", this.status).textContent = "9:41";
    const right = el("span", "cc-ip-status-icons", this.status);
    right.innerHTML =
      '<svg viewBox="0 0 18 12" width="17" height="11"><rect x="0" y="8" width="3" height="4" rx="1" fill="currentColor"/><rect x="5" y="5.5" width="3" height="6.5" rx="1" fill="currentColor"/><rect x="10" y="3" width="3" height="9" rx="1" fill="currentColor"/><rect x="15" y="0" width="3" height="12" rx="1" fill="currentColor"/></svg>' +
      '<svg viewBox="0 0 26 12" width="25" height="12"><rect x=".5" y=".5" width="22" height="11" rx="3.5" fill="none" stroke="currentColor" opacity=".45"/><rect x="2" y="2" width="17" height="8" rx="2" fill="currentColor"/><rect x="23.5" y="4" width="1.8" height="4" rx="1" fill="currentColor" opacity=".45"/></svg>';
    el("i", "cc-ip-island", this.screen);
    el("i", "cc-ip-home", this.screen);
    this.finger = el("i", "cc-ip-finger", this.screen);
    holder.animate([{ opacity: 0, transform: "translateY(30px) scale(.96)" }, { opacity: 1, transform: "none" }], { duration: 450, easing: EASE, fill: "both" });
  }

  setScale(scale: number) {
    this.scale = scale;
    const holder = this.frame.parentElement!;
    holder.style.width = `${Phone.W * scale}px`;
    holder.style.height = `${Phone.H * scale}px`;
    this.frame.style.transform = `scale(${scale})`;
  }

  /** A new screen, sliding in over the last (dark ones turn the status bar white). */
  view(className: string, dark = false): HTMLElement {
    const old = [...this.screen.querySelectorAll(".cc-ip-view")];
    const v = el("div", `cc-ip-view ${className}`, this.screen);
    this.screen.insertBefore(v, this.status);
    this.screen.toggleAttribute("data-dark", dark);
    v.animate([{ opacity: 0, transform: "translateX(18px)" }, { opacity: 1, transform: "none" }], { duration: 320, easing: EASE, fill: "both" });
    setTimeout(() => old.forEach((o) => o.remove()), 340);
    return v;
  }

  /** Something over the current view (a sheet, a shade). */
  overlay(className: string): HTMLElement {
    const o = el("div", className, this.screen);
    this.screen.insertBefore(o, this.status);
    return o;
  }

  /** The finger glides to `target`, presses (holding a moment when `hold`), and a ripple marks the tap. */
  async tap(target: HTMLElement, hold = false): Promise<void> {
    const s = this.screen.getBoundingClientRect();
    const t = target.getBoundingClientRect();
    const x = (t.left + t.width / 2 - s.left) / this.scale;
    const y = (t.top + t.height / 2 - s.top) / this.scale;
    const from = `translate(${this.at.x}px, ${this.at.y}px)`;
    const to = `translate(${x}px, ${y}px)`;
    this.at = { x, y };
    this.finger.style.opacity = "1";
    await this.finger.animate([{ transform: from }, { transform: to }], { duration: 520, easing: EASE, fill: "forwards" }).finished.catch(() => undefined);
    this.finger.style.transform = to;
    this.finger.animate([{ transform: to }, { transform: `${to} scale(.78)` }, { transform: to }], { duration: hold ? 700 : 260 });
    const ripple = el("i", "cc-ip-ripple", this.screen, { left: `${x}px`, top: `${y}px` });
    target.animate([{ filter: "brightness(1)" }, { filter: "brightness(.85)" }, { filter: "brightness(1)" }], { duration: hold ? 700 : 300 });
    await new Promise((resolve) => setTimeout(resolve, hold ? 700 : 320));
    ripple.remove();
  }
}
