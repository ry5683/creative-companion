/**
 * Lively: the companion square floats free around the app. Ported from the
 * prototype's Lively engine (v40: `move()`, `draw()`, `choose()`, `fly()`,
 * `react()`, `homeY()`), without the parts that arrive later: tips and the
 * spotlight (4c), and quirks, mood glow and shapes (4d).
 *
 * - He flies on curved paths with banking, stretch, hover drift and the odd
 *   loop, and picks his own resting spots, never on photos, text, buttons or
 *   the bars. On phones he can peek in from the screen edges.
 * - Your square waits in the bar's nest: it fills the box while he's away,
 *   breathing and leaning toward him, and shrinks as he comes to dock.
 * - He circles your square, docks with it for a while, or joins it on the
 *   nearest diagonal to react together; alone he reacts where he is (flip,
 *   perk, ponder, loop, droop, flag).
 * - When everything's approved, the pair rushes to center stage, grows big
 *   and plays the idea-born moment.
 * - He dozes after 35 s idle (only breathing), gets curious about the
 *   pointer, moves away when it comes too close, and can be dragged or
 *   nudged with a quick swipe.
 *
 * Browser only. The overlay SVG and the hit button belong to the caller.
 */

import { IDEA_K, PAIR_D } from "../mark";
import { clamp as cl, eyesSvg, lerp, markDefs, type CompanionState } from "./face";

export type Personality = "curious" | "easy" | "playful";
/** His own reactions in Lively, besides the shared ones. */
export type LivelyState = CompanionState | "flip" | "perk" | "ponder" | "loop";

type Rect = { left: number; right: number; top: number; bottom: number };
type Merge = { kind: "meet" | "home" | "stage"; state: LivelyState; until: number; hold: number };
type Path = { x0: number; y0: number; x1: number; y1: number; qx: number; qy: number; t0: number; dur: number; loop: { at: number; r: number; dir: number } | null };

/** What he must never rest on. The bars count too (see topLimit and dockTop). */
const SHIELD =
  "img,video,canvas,h1,h2,h3,h4,p,li,dt,dd,label,button,a,input,textarea,select,summary,table,form,[role=dialog],[role=menu],[data-companion-avoid]";
/** What he likes to be near, on any page. */
const FOCUS = ["[data-companion-focus]", "main h1"];
const DIAG = [-Math.PI / 4, Math.PI / 4, (3 * Math.PI) / 4, (-3 * Math.PI) / 4];
/** Alone, he reacts with his own moves. */
const SOLO: Partial<Record<LivelyState, LivelyState>> = { nod: "flip", listen: "perk", think: "ponder", joy: "loop" };
/** How often he goes home, circles, or wanders, and how long he waits between whims. */
const WHIMS: Record<Personality, [number, number, number]> = { curious: [0.12, 0.3, 1], easy: [0.34, 0.44, 1.7], playful: [0.08, 0.52, 0.7] };

const f = (n: number) => n.toFixed(1);
const now = () => performance.now() / 1000;

function spring(px: number, py: number, vx: number, vy: number, gx: number, gy: number, k: number, c: number, max: number, dt: number) {
  vx += (k * (gx - px) - c * vx) * dt;
  vy += (k * (gy - py) - c * vy) * dt;
  const sp = Math.hypot(vx, vy);
  if (sp > max) {
    vx *= max / sp;
    vy *= max / sp;
  }
  return [px + vx * dt, py + vy * dt, vx, vy] as const;
}

function nearestDiag(a: number) {
  let best = DIAG[0];
  let bd = 9;
  for (const g of DIAG) {
    const d = Math.abs(Math.atan2(Math.sin(a - g), Math.cos(a - g)));
    if (d < bd) {
      bd = d;
      best = g;
    }
  }
  return best;
}

export interface LivelyHost {
  overlay: SVGSVGElement;
  hit: HTMLButtonElement;
  personality: () => Personality;
  eyeColor: () => string;
  say: (text: string, ms?: number) => void;
  /** Something keeps him thinking (a draft being written). */
  thinking: () => boolean;
  /** He has glided home and docked: the bar shows the Calm or Quiet mark now. */
  retired: (mode: "calm" | "quiet") => void;
}

export class LivelyEngine {
  // His body.
  S = 36;
  cx: number | null = null;
  cy = 0;
  cvx = 0;
  cvy = 0;
  cs = 1;
  csv = 0;
  // Your square.
  yx = 0;
  yy = 0;
  yvx = 0;
  yvy = 0;
  ys = 1;
  ysv = 0;
  ym: [number, number] | null = null;
  // Where he's headed.
  gx = 0;
  gy = 0;
  path: Path | null = null;
  why = "";
  next = 0;
  check = 0;
  orbit: { until: number; dir: number } | null = null;
  merge: Merge | null = null;
  merged = false;
  join = 0;
  eo = 0;
  th = -Math.PI / 4;
  thT = -Math.PI / 4;
  thNext = 0;
  mood = 1;
  moodNext = 0;
  stageSc: number | null = null;
  ph = Math.random() * 6;
  last = now();
  leftAt = -9;
  doze = false;
  drag: { ox: number; oy: number; sx: number; sy: number; moved: boolean } | null = null;
  dragged = -9;
  nudged = -9;
  enter = false;
  retire: "calm" | "quiet" | null = null;
  closeT: number | null = null;
  fl = 0;
  dt = 0.016;
  lookT = 0;
  // His face.
  st: LivelyState = "rest";
  t0 = 0;
  gazeX = -0.3;
  gazeY = 0.2;
  tx = -0.3;
  ty = 0.2;
  blink = 0;
  nextBlink = 2;
  moving = false;
  // The pointer.
  px: number | null = null;
  py = 0;
  pt = -9;
  pvx = 0;
  pvy = 0;

  private raf = 0;
  private lastFrame = 0;
  private timers: ReturnType<typeof setTimeout>[] = [];
  private off: (() => void)[] = [];

  constructor(private host: LivelyHost) {}

  /* ---------- life cycle ---------- */

  /** Starts flying. From the bar: he begins docked in the nest, hops and flies out. */
  start(from: "bar" | "welcome" | "page") {
    this.listen();
    this.retire = null;
    this.closeT = null;
    if (from === "bar") {
      this.cx = null;
      this.enter = true;
      this.merge = null;
      this.merged = false;
      this.later(0.45, () => {
        this.go("joy");
        this.later(0.7, () => {
          if (this.cx == null) return;
          this.merge = null;
          this.merged = false;
          this.choose("start");
          this.next = now() + 4;
        });
      });
    } else if (from === "page") {
      this.cx = null;
    }
    this.lastFrame = performance.now();
    if (!this.raf) this.raf = requestAnimationFrame(this.frame);
  }

  /** The welcome hands the pair over where it drew them (a 100-box SVG's rect). */
  handOff(r: DOMRect) {
    const k = r.width / 100;
    const S = (this.S = innerWidth < 700 ? 30 : 36);
    this.yx = r.left + (50 - PAIR_D) * k - S / 2;
    this.yy = r.top + (50 + PAIR_D) * k - S / 2;
    this.cx = r.left + (50 + PAIR_D) * k - S / 2;
    this.cy = r.top + (50 - PAIR_D) * k - S / 2;
    this.cs = this.ys = (52 * k) / S;
    this.csv = this.ysv = this.cvx = this.cvy = this.yvx = this.yvy = 0;
    this.join = 0;
    this.eo = 1;
    this.merge = null;
    this.merged = false;
    this.leftAt = now();
    this.last = now();
    this.th = this.thT = -Math.PI / 4;
    this.gazeX = -0.6;
    this.gazeY = 0.6;
    this.go("rest");
    this.choose("start");
    this.next = now() + 4;
    this.start("welcome");
  }

  /** Glides home and docks, then hands over to the bar mark (eyes close first for Quiet). */
  retireTo(mode: "calm" | "quiet") {
    if (this.cx == null) return this.host.retired(mode);
    this.retire = mode;
    this.closeT = null;
    this.orbit = null;
    this.path = null;
    this.drag = null;
    if (!(this.merge && this.merge.kind === "home" && this.merged)) {
      this.merge = { kind: "home", state: "rest", until: now() + 99, hold: 99 };
      this.merged = false;
      this.th = this.thT = -Math.PI / 4;
    } else this.merge.until = now() + 99;
    this.go("rest");
    this.host.say(mode === "quiet" ? "Going quiet." : "I'll stay put.", 1400);
  }

  /** Changed his mind about retiring. */
  stayLively() {
    if (!this.retire) return;
    this.retire = null;
    this.closeT = null;
    if (this.merge) this.merge.until = now() + 0.4;
  }

  stop() {
    cancelAnimationFrame(this.raf);
    this.raf = 0;
    this.timers.forEach(clearTimeout);
    this.timers = [];
    this.off.forEach((fn) => fn());
    this.off = [];
    this.host.overlay.innerHTML = "";
  }

  private later(s: number, fn: () => void) {
    this.timers.push(setTimeout(fn, s * 1000));
  }

  /* ---------- reactions ---------- */

  go(s: LivelyState) {
    // Near the top bar there's no room for a loop: a flip, or just a perk.
    if (this.cx != null && !this.merged) {
      const hr = this.cy + this.S / 2 - (this.S * this.cs) / 2 - this.topLimit();
      if (s === "loop" && hr < 46) s = hr > 16 ? "flip" : "perk";
      if (s === "flip" && hr < 16) s = "perk";
      if ((s === "bounce" || s === "joy") && hr < 12) s = "perk";
    }
    this.st = s;
    this.t0 = now();
  }

  /**
   * An action happened. Alone he reacts where he is; when he's already
   * joined with your square they react together. "stage" sends the pair to
   * center stage (everything approved).
   */
  react(state: LivelyState, kind: "meet" | "home" | "stage" = "meet", hold = 1.2) {
    if (this.merge && this.merged) {
      this.go(state);
      this.merge.until = Math.max(this.merge.until, now() + hold);
      this.merge.state = state;
      return;
    }
    if (kind !== "stage") {
      this.go(SOLO[state] ?? state);
      this.doze = false;
      this.last = now();
      return;
    }
    this.path = null;
    this.orbit = null;
    this.merge = { kind, state, until: now() + hold + 1.5, hold };
    this.merged = false;
    this.doze = false;
    this.th = this.thT = nearestDiag(this.cx != null ? this.relAng() : -Math.PI / 4);
  }

  /* ---------- the page around him ---------- */

  private topLimit() {
    const bar = document.querySelector("[data-top-bar]");
    return (bar ? Math.max(0, bar.getBoundingClientRect().bottom) : 0) + 6;
  }

  private dockTop() {
    const dock = document.querySelector("[data-voice-dock]");
    return dock ? dock.getBoundingClientRect().top : innerHeight;
  }

  private shields(): Rect[] {
    const out: Rect[] = [];
    const H = innerHeight;
    const W = innerWidth;
    document.querySelectorAll(SHIELD).forEach((el) => {
      if (el === this.host.hit) return;
      const r = el.getBoundingClientRect();
      if (r.width < 2 || r.bottom < 0 || r.top > H || r.right < 0 || r.left > W) return;
      out.push(r);
    });
    const top = this.topLimit();
    out.push({ left: 0, right: W, top: -999, bottom: top - 6 });
    out.push({ left: 0, right: W, top: this.dockTop() - 8, bottom: H + 999 });
    return out;
  }

  private hits(x: number, y: number, S: number, rs: Rect[], pad: number) {
    return rs.some((r) => x + S - 4 > r.left - pad && x + 4 < r.right + pad && y + S - 4 > r.top - pad && y + 4 < r.bottom + pad);
  }

  private hitsC(x: number, y: number, sc: number, rs: Rect[], pad: number) {
    const S = this.S;
    const Ss = S * sc;
    return this.hits(x + S / 2 - Ss / 2, y + S / 2 - Ss / 2, Ss, rs, pad);
  }

  private focusPt() {
    for (const sel of FOCUS) {
      const el = document.querySelector(sel);
      if (!el) continue;
      const r = el.getBoundingClientRect();
      if (r.bottom > 70 && r.top < innerHeight - 90) return { x: r.left + r.width / 2, y: r.top + Math.min(r.height / 2, 60) };
    }
    return null;
  }

  private barFocused() {
    const a = document.activeElement;
    return !!(a && a.closest && a.closest("[data-voice-dock]"));
  }

  /** Busy moments keep him with your square. */
  private sticky() {
    return !!this.retire || this.merge?.kind === "stage" || this.host.thinking() || this.barFocused();
  }

  /** Where your square sits in the nest; and, when he docks, the pair's spot. */
  private home() {
    const n = document.querySelector("[data-companion-nest]");
    const S = this.S;
    if (!n) return { x: innerWidth / 2, y: innerHeight - 60, hs: 1, fill: 1, alone: false };
    const r = n.getBoundingClientRect();
    const hs = (0.52 * r.width) / S;
    const ncx = r.left + r.width / 2;
    const ncy = r.top + r.height / 2;
    const fill = (0.8 * r.width) / S;
    const coming =
      this.merge?.kind === "home" && (this.merged || this.cx == null || Math.hypot(this.cx + S / 2 - ncx, this.cy + S / 2 - ncy) < 170);
    if (!coming) {
      // Alone: it fills the box, breathes, and leans a little toward him.
      const dx = (this.cx ?? ncx) - ncx;
      const dy = (this.cx == null ? ncy : this.cy) - ncy;
      const q = Math.hypot(dx, dy) || 1;
      return { x: ncx - S / 2 + (dx / q) * 1.2, y: ncy - S / 2 + (dy / q) * 1.2 + 0.6 * Math.sin(now() * 1.1), hs, fill, alone: true };
    }
    const d = ((S * 2 * PAIR_D) / 52) * hs;
    const ox = d * cl(1.5 * Math.cos(this.th), -1, 1);
    const oy = d * cl(1.5 * Math.sin(this.th), -1, 1);
    return { x: ncx - ox / 2 - S / 2, y: ncy - oy / 2 - S / 2, hs, fill, alone: false };
  }

  private offset(th: number, r = 1): [number, number] {
    const d = ((this.S * 2 * PAIR_D) / 52) * ((this.cs + this.ys) / 2) * r;
    return [d * cl(1.5 * Math.cos(th), -1, 1), d * cl(1.5 * Math.sin(th), -1, 1)];
  }

  private relAng() {
    return Math.atan2(this.cy - this.yy, (this.cx ?? 0) - this.yx);
  }

  /* ---------- choosing where to go ---------- */

  choose(why: string) {
    const S = this.S;
    const rs = this.shields();
    const W = innerWidth;
    const H = innerHeight;
    const top = this.topLimit();
    const F = this.focusPt();
    const pers = this.host.personality();
    const pointerFresh = this.px != null && now() - this.pt < 4;
    const explore = why === "idle" && Math.random() < 0.25;
    const curious = why !== "shy" && pointerFresh && Math.random() < (pers === "curious" ? 0.45 : 0.25);
    let best: { x: number; y: number } | null = null;
    let bs = -1e9;
    const size = Math.max(1, this.mood);
    for (let y = top + 8; y < H - S - 8; y += 16) {
      const row: [number, number, boolean][] = [];
      for (let x = 10; x < W - S - 10; x += 16) row.push([x, y, false]);
      // Peeking in from the screen edges.
      row.push([-S * 0.38, y, true], [W - S * 0.62, y, true]);
      for (const [x, yy, edge] of row) {
        if (this.hitsC(x, yy, size, rs, edge ? 0 : 10)) continue;
        const cx = x + S / 2;
        const cy = yy + S / 2;
        let sc = Math.random() * 60 - (edge ? (W < 700 ? 10 : 120) : 0);
        if (why === "near") sc = Math.random() * 8 - Math.hypot(x - (this.cx ?? x), yy - this.cy);
        else if (curious && this.px != null) sc -= Math.abs(Math.hypot(cx - this.px, cy - this.py) - 100) * 0.8;
        else {
          if (F && !explore) sc -= Math.abs(Math.hypot(cx - F.x, cy - F.y) - (W < 700 ? 80 : 160)) * 0.8;
          if (this.px != null && now() - this.pt < 3) sc -= Math.max(0, (why === "shy" ? 200 : 120) - Math.hypot(cx - this.px, cy - this.py)) * 1.5;
        }
        if (this.cx != null) sc -= Math.hypot(x - this.cx, yy - this.cy) * (explore ? 0.02 : 0.1);
        if (sc > bs) {
          bs = sc;
          best = { x, y: yy };
        }
      }
    }
    if (!best) {
      this.orbit = { until: now() + 6, dir: 1 };
      return;
    }
    this.gx = best.x;
    this.gy = best.y;
    this.why = why;
    this.orbit = null;
    this.fly(why);
  }

  /** A curved flight: a bezier with a random bend, sometimes a loop on the way. */
  private fly(why: string) {
    if (this.cx == null) return;
    const x0 = this.cx;
    const y0 = this.cy;
    const dx = this.gx - x0;
    const dy = this.gy - y0;
    const dist = Math.hypot(dx, dy);
    if (dist < 6) {
      this.path = null;
      return;
    }
    const bend = (Math.random() < 0.5 ? -1 : 1) * (0.25 + Math.random() * 0.45) * dist;
    const nx = -dy / dist;
    const ny = dx / dist;
    const fast = why === "shy" || why === "blocked";
    const pers = this.host.personality();
    const loopChance = pers === "playful" ? 0.5 : pers === "easy" ? 0.08 : 0.22;
    this.path = {
      x0,
      y0,
      x1: this.gx,
      y1: this.gy,
      qx: (x0 + this.gx) / 2 + nx * bend,
      qy: (y0 + this.gy) / 2 + ny * bend - Math.min(60, dist * 0.15),
      t0: now(),
      dur: (fast ? 0.45 : 0.8) + dist / (fast ? 520 : 260 + Math.random() * 120),
      loop:
        !fast && dist > 180 && Math.random() < loopChance
          ? { at: 0.35 + Math.random() * 0.3, r: 18 + Math.random() * 16, dir: Math.random() < 0.5 ? 1 : -1 }
          : null,
    };
  }

  private pathPt(p: Path, t: number) {
    const u = cl((t - p.t0) / p.dur);
    const e = 0.5 - 0.5 * Math.cos(Math.PI * u);
    const a = 1 - e;
    let x = a * a * p.x0 + 2 * a * e * p.qx + e * e * p.x1;
    let y = a * a * p.y0 + 2 * a * e * p.qy + e * e * p.y1;
    if (p.loop) {
      const q = (u - p.loop.at) / 0.22;
      if (q > 0 && q < 1) {
        const th = 2 * Math.PI * q;
        x += p.loop.dir * p.loop.r * Math.sin(th);
        y -= p.loop.r * (1 - Math.cos(th));
      }
    }
    return [x, y, u] as const;
  }

  /* ---------- input ---------- */

  private listen() {
    if (this.off.length) return;
    const hit = this.host.hit;
    const onMove = (e: PointerEvent) => {
      const t0 = now();
      const dtp = Math.max(0.008, t0 - this.pt);
      if (this.px != null && t0 - this.pt < 0.1) {
        this.pvx = (e.clientX - this.px) / dtp;
        this.pvy = (e.clientY - this.py) / dtp;
      } else this.pvx = this.pvy = 0;
      this.px = e.clientX;
      this.py = e.clientY;
      this.pt = t0;
      if (this.drag && Math.hypot(e.clientX - this.drag.sx, e.clientY - this.drag.sy) > 4) this.drag.moved = true;
      if (this.doze) {
        this.doze = false;
        this.go("bounce");
      }
      this.last = t0;
    };
    const onDown = (e: PointerEvent) => {
      if (this.cx == null) return;
      e.preventDefault();
      this.px = e.clientX;
      this.py = e.clientY;
      this.pt = now();
      this.drag = { ox: e.clientX - this.cx, oy: e.clientY - this.cy, sx: e.clientX, sy: e.clientY, moved: false };
      this.orbit = null;
      if (this.merged && !this.sticky()) this.merge = null;
      this.merged = false;
      try {
        hit.setPointerCapture(e.pointerId);
      } catch {
        // Fine without capture.
      }
    };
    const onUp = () => {
      const dr = this.drag;
      if (!dr) return;
      this.drag = null;
      if (!dr.moved || this.cx == null) return;
      this.dragged = now();
      this.last = now();
      const S = this.S;
      if (Math.hypot(this.cx - this.yx, this.cy - this.yy) < S * 1.1) {
        this.react("joy", "home", 0.8);
        this.merge = { kind: "home", state: "joy", until: now() + 2.3, hold: 0.8 };
        this.host.say("Back together.");
        return;
      }
      this.gx = cl(this.cx, -S * 0.4, innerWidth - S * 0.6);
      this.gy = cl(this.cy, 64, innerHeight - S - 8);
      this.cvx = cl(this.cvx * 0.3, -200, 200);
      this.cvy = cl(this.cvy * 0.3, -200, 200);
      this.why = "dropped";
      this.path = null;
      this.next = now() + 10;
      if (this.hitsC(this.gx, this.gy, this.cs, this.shields(), -2)) {
        this.choose("near");
        this.why = "dropped";
        this.host.say("Scooting over a little.", 1600);
      } else this.host.say(["Okay, I'll stay here.", "Comfy.", "Got it."][Math.floor(Math.random() * 3)], 1600);
    };
    const onClick = () => {
      if (now() - this.dragged < 0.4) return;
      this.last = now();
      if (this.cx != null && (this.cx < 0 || this.cx > innerWidth - this.S)) this.choose("near");
      this.go(Math.random() < 0.5 ? "bounce" : "joy");
      this.host.say(["Hi!", "Still here.", "That tickles.", "Need anything?"][Math.floor(Math.random() * 4)]);
    };
    const onScroll = (() => {
      let lastY = scrollY;
      return () => {
        const dy = scrollY - lastY;
        lastY = scrollY;
        if (this.cx == null) return;
        this.last = now();
        this.check = Math.min(this.check, 0.15);
        if (!this.merged && !this.drag && !this.path) this.cvy -= cl(dy * 5, -260, 260);
      };
    })();
    const onVisible = () => {
      if (!document.hidden && !this.raf) {
        this.lastFrame = performance.now();
        this.raf = requestAnimationFrame(this.frame);
      }
    };
    document.addEventListener("pointermove", onMove, { passive: true });
    hit.addEventListener("pointerdown", onDown);
    document.addEventListener("pointerup", onUp);
    hit.addEventListener("click", onClick);
    addEventListener("scroll", onScroll, { passive: true });
    document.addEventListener("visibilitychange", onVisible);
    this.off.push(
      () => document.removeEventListener("pointermove", onMove),
      () => hit.removeEventListener("pointerdown", onDown),
      () => document.removeEventListener("pointerup", onUp),
      () => hit.removeEventListener("click", onClick),
      () => removeEventListener("scroll", onScroll),
      () => document.removeEventListener("visibilitychange", onVisible),
    );
  }

  /* ---------- the frame ---------- */

  private frame = (n: number) => {
    this.raf = 0;
    if (document.hidden) return;
    const dt = Math.min(0.05, (n - this.lastFrame) / 1000);
    this.lastFrame = n;
    const t = n / 1000;
    try {
      this.face(t, dt);
      if (this.move(t, dt) === "retired") return;
    } catch (cause) {
      console.error(cause);
    }
    this.raf = requestAnimationFrame(this.frame);
  };

  /** Blinks and where he looks (the gaze itself is set in move()). */
  private face(t: number, dt: number) {
    this.nextBlink -= dt;
    if (this.nextBlink <= 0) {
      this.blink = 0.11;
      this.nextBlink = 2.5 + Math.random() * 4.5;
    }
    this.blink -= dt;
    if (this.px != null && t - this.pt < 2.5 && !this.moving && this.cx != null) {
      const dx = this.px - (this.cx + this.S * 0.7);
      const dy = this.py - (this.cy + this.S * 0.4);
      const d = Math.hypot(dx, dy) || 1;
      this.tx = (dx / d) * Math.min(1, d / 90);
      this.ty = (dy / d) * Math.min(1, d / 90);
    }
    if (this.st === "listen" && !this.moving) {
      this.tx = -0.5;
      this.ty = -0.6;
    }
    const k = Math.min(1, dt * 8);
    this.gazeX += (this.tx - this.gazeX) * k;
    this.gazeY += (this.ty - this.gazeY) * k;
  }

  private move(t: number, dt: number): "retired" | void {
    const hit = this.host.hit;
    this.S = innerWidth < 700 ? 30 : 36;
    const S = this.S;
    const H = this.home();

    if (this.cx == null && this.enter) {
      // Out of the bar: he starts docked with your square and hops.
      this.enter = false;
      this.th = this.thT = -Math.PI / 4;
      this.cs = this.ys = H.hs;
      this.csv = this.ysv = 0;
      this.merge = { kind: "home", state: "rest", until: now() + 0.7, hold: 0.7 };
      this.merged = true;
      this.join = 1;
      const H2 = this.home();
      const [ox, oy] = this.offset(this.th);
      this.yx = H2.x;
      this.yy = H2.y;
      this.cx = H2.x + ox;
      this.cy = H2.y + oy;
      this.cvx = this.cvy = this.yvx = this.yvy = 0;
      this.next = t + 4;
      this.go("bounce");
    }
    if (this.cx == null) {
      const d = this.offset(this.th)[0];
      this.yx = H.x;
      this.yy = H.y;
      this.cx = H.x + d;
      this.cy = H.y - d;
      this.choose("start");
      this.next = t + 4;
    }
    let cx = this.cx!;

    // Dozing after 35 s with nothing happening: he stays where he is.
    const dz = !this.merge && !this.drag && !this.retire && t - this.last > 35;
    if (dz && !this.doze) {
      this.path = null;
      this.orbit = null;
      this.gx = cx;
      this.gy = this.cy;
      this.mood = Math.min(this.mood, 1);
    }
    this.doze = dz;

    const inBar = this.barFocused();
    if (inBar && !this.drag) {
      if (this.merged) {
        if (this.st !== "listen" && this.st !== "think") this.go("listen");
      } else if (this.st !== "perk" && this.st !== "ponder") this.go("perk");
    }
    if (this.host.thinking() && !this.merged && this.st === "rest") this.go("ponder");

    // A quick pointer swipe through him is a nudge.
    if (
      !this.drag &&
      now() - this.dragged > 0.8 &&
      this.px != null &&
      t - this.pt < 0.12 &&
      Math.hypot(this.pvx, this.pvy) > 260 &&
      Math.hypot(this.px - (cx + S / 2), this.py - (this.cy + S / 2)) < S * 0.8 &&
      t - this.nudged > 0.6
    ) {
      this.nudged = t;
      this.path = null;
      this.cvx += cl(this.pvx * 0.9, -700, 700);
      this.cvy += cl(this.pvy * 0.9, -700, 700);
      this.orbit = null;
      if (this.merge && !this.sticky()) this.merge = null;
      this.merged = false;
      this.go("bounce");
      this.later(0.35, () => {
        if (!this.merge) this.choose("shy");
      });
      this.next = t + 6;
    }

    // Targets for both squares: [x, y] and spring [stiffness, damping, top speed].
    let yg: [number, number] = [H.x, H.y];
    let yk: [number, number, number] = [11, 6.6, 800];
    let cg: [number, number] | null = [this.gx, this.gy];
    let ck: [number, number, number] = [7, 3.4, 600];
    if (!this.merge && !this.orbit) {
      if (this.path) {
        const [px, py, u] = this.pathPt(this.path, t);
        cg = [px, py];
        ck = [16, 5.2, 900];
        if (u >= 1) this.path = null;
      } else if (this.doze) {
        ck = [5, 5, 30];
      } else {
        // Hovering: a gentle drift around his spot.
        const ph = this.ph;
        cg = [this.gx + 6 * Math.sin(t * 0.83 + ph) + 3 * Math.sin(t * 2.1 + ph * 2), this.gy + 5 * Math.sin(t * 1.27 + ph) + 2 * Math.cos(t * 2.7)];
        ck = [7, 3.4, 200];
      }
    }
    if (t - this.nudged < 0.35) ck = [0, 1.2, 900];

    if (this.merge) {
      const m = this.merge;
      // Joined and listening or thinking, they glide around each other.
      if (this.merged && m.kind !== "home" && (this.st === "listen" || this.st === "think") && t > this.thNext) {
        this.thNext = t + 2.2 + Math.random() * 2.5;
        this.thT = this.th + (Math.random() < 0.5 ? 1 : -1) * (Math.PI / 2);
      }
      this.th += cl(Math.atan2(Math.sin(this.thT - this.th), Math.cos(this.thT - this.th)), -1.3 * dt, 1.3 * dt);
      const [ox, oy] = this.offset(this.th);
      if (m.kind === "stage") {
        const stage = document.querySelector("[data-companion-stage]");
        let px = innerWidth / 2;
        let py = innerHeight / 2 - 120;
        if (stage) {
          const r = stage.getBoundingClientRect();
          px = r.left + r.width / 2;
          py = r.top + r.height / 2;
        }
        const TL = this.topLimit();
        const BT = this.dockTop() + 8;
        const sc = Math.min(innerWidth < 700 ? 2.6 : 3.4, (BT - TL - 12) / (S * 1.62));
        const half0 = S * sc * 0.81;
        const offScreen = !!stage && (py < TL + half0 - 24 || py > BT - half0 + 24);
        if (sc < 1.25 || offScreen) {
          // No room for the finale: it breaks apart rather than cover the page.
          this.merge = null;
          this.merged = false;
          this.stageSc = null;
          this.go("loop");
          this.choose("leave");
          this.next = t + 4;
        } else {
          this.stageSc = this.stageSc == null ? sc : lerp(this.stageSc, sc, Math.min(1, dt * 6));
          const half = S * this.stageSc * 0.81;
          py = cl(py, TL + half, BT - half);
          yg = [px - ox / 2 - S / 2, py - oy / 2 - S / 2];
          yk = [34, 11, 2600];
          cg = this.merged ? null : [this.yx + ox, this.yy + oy];
          ck = [44, 13, 2800];
        }
      } else if (m.kind === "home") {
        cg = [this.yx + ox, this.yy + oy];
        ck = [10, 6.3, 700];
      } else if (!this.merged) {
        // Your square comes to him.
        yg = [cl(cx - ox, 4, innerWidth - S - 4), cl(this.cy - oy, 70, innerHeight - S - 4)];
        cg = [this.gx, this.gy];
        if (yg[0] !== cx - ox || yg[1] !== this.cy - oy) {
          cg = [yg[0] + ox, yg[1] + oy];
          ck = [10, 6.3, 500];
        }
      } else {
        yg = this.ym ?? [this.yx, this.yy];
        yk = [8, 5.6, 300];
      }
    } else if (this.orbit && t < this.orbit.until) {
      // Circling your square, as he pleases.
      this.th += this.orbit.dir * (0.5 + 0.35 * Math.sin(t * 0.6)) * dt;
      const [ox, oy] = this.offset(this.th, 1.15 + 0.3 * Math.sin(t * 0.8));
      cg = [this.yx + ox, this.yy - Math.abs(oy)];
      ck = [10, 4.5, 420];
    } else if (this.orbit) {
      this.orbit = null;
      this.choose("idle");
      this.next = t + 4 + Math.random() * 5;
    }

    [this.yx, this.yy, this.yvx, this.yvy] = spring(this.yx, this.yy, this.yvx, this.yvy, yg[0], yg[1], ...yk, dt);
    if (this.drag && this.px != null) {
      const nx = this.px - this.drag.ox;
      const ny = this.py - this.drag.oy;
      this.cvx = lerp(this.cvx, (nx - cx) / Math.max(dt, 0.001), 0.4);
      this.cvy = lerp(this.cvy, (ny - this.cy) / Math.max(dt, 0.001), 0.4);
      cx = nx;
      this.cy = ny;
    } else if (cg) [cx, this.cy, this.cvx, this.cvy] = spring(cx, this.cy, this.cvx, this.cvy, cg[0], cg[1], ...ck, dt);
    this.cx = cx;

    if (this.merge && !this.drag) {
      const [ox, oy] = this.offset(this.th);
      const gap = Math.hypot(cx - (this.yx + ox), this.cy - (this.yy + oy));
      this.join += ((this.merged || gap < 46 ? 1 : 0) - this.join) * Math.min(1, dt * 5);
      if (!this.merged && gap < (this.merge.kind === "stage" ? 6 : 2.5) && (this.merge.kind !== "home" || Math.abs(this.ys - H.hs) < 0.06)) {
        this.merged = true;
        this.ym = this.merge.kind === "home" ? null : [this.yx, this.yy];
        this.merge.until = now() + this.merge.hold;
        this.thNext = t + 2;
        this.go(this.merge.state);
      }
      if (this.merged) {
        const a = Math.min(1, dt * 14);
        cx = this.cx = cx + (this.yx + ox - cx) * a;
        this.cy += (this.yy + oy - this.cy) * a;
        this.cvx += (this.yvx - this.cvx) * a;
        this.cvy += (this.yvy - this.cvy) * a;
      }
      if (this.merged && now() > this.merge.until && (this.st === "rest" || this.st === "listen") && !this.sticky()) {
        // They separate: he springs off, then circles or flies somewhere.
        if (this.merge.kind === "home") this.leftAt = t;
        this.go("rest");
        this.merge = null;
        this.merged = false;
        this.cvx += Math.cos(this.th) * 120;
        this.cvy += Math.sin(this.th) * 120 - 60;
        if (Math.random() < 0.3) this.orbit = { until: t + 3 + Math.random() * 4, dir: Math.random() < 0.5 ? 1 : -1 };
        else {
          this.choose("leave");
          this.next = t + 4 + Math.random() * 5;
        }
      } else if (this.merge && !this.merged && now() > this.merge.until + 3) this.merge = null;
    }

    if (!this.merge && !this.orbit && !this.drag) {
      if (!this.doze) this.check -= dt;
      if (this.check <= 0) {
        // Something moved under him (a scroll, a new card): he finds another spot.
        this.check = 0.35;
        const rs = this.shields();
        const resting = Math.hypot(this.cvx, this.cvy) < 60;
        if (
          (!this.path && resting && this.hitsC(cx, this.cy, this.cs, rs, -2)) ||
          (this.hitsC(this.gx, this.gy, Math.max(this.cs, this.mood), rs, this.why === "dropped" ? -2 : 5) && this.gx > 0 && this.gx < innerWidth - S)
        ) {
          this.choose("blocked");
          this.next = t + 5;
        }
      }
      if (t > this.next && !this.doze) {
        const [home, orbit, wait] = WHIMS[this.host.personality()];
        const r = Math.random();
        if (r < home) {
          this.path = null;
          this.merge = { kind: "home", state: "rest", until: now() + 6 + Math.random() * 7, hold: 5 + Math.random() * 6 };
          this.merged = false;
          this.th = this.thT = -Math.PI / 4;
        } else if (r < orbit) {
          this.orbit = { until: t + 5 + Math.random() * 6, dir: Math.random() < 0.5 ? 1 : -1 };
          this.th = this.relAng();
        } else this.choose("idle");
        this.next = t + (4 + Math.random() * 7) * wait;
      }
    }
    if (!this.merge) this.join += (0 - this.join) * Math.min(1, dt * 4);
    this.dt = dt;

    // Where he looks: where he's flying, what he's pondering, the bar he's listening to, or around.
    const sp = Math.hypot(this.cvx, this.cvy);
    if (this.st === "ponder" && sp < 45) {
      this.tx = 0.3 * Math.sin(t * 1.5);
      this.ty = -0.9;
      this.lookT = t + 0.5;
    }
    if (this.st === "perk" && inBar && sp < 45) {
      const bi = document.querySelector("[data-voice-dock] input");
      if (bi) {
        const r = bi.getBoundingClientRect();
        const dx = r.left + 40 - (cx + S / 2);
        const dy = r.top + r.height / 2 - (this.cy + S / 2);
        const q = Math.hypot(dx, dy) || 1;
        this.tx = dx / q;
        this.ty = dy / q;
        this.lookT = t + 0.5;
      }
    }
    if (sp > 45 && !this.merged) {
      const q = Math.max(sp, 1);
      this.tx = (this.cvx / q) * cl(sp / 160, 0, 1);
      this.ty = (this.cvy / q) * cl(sp / 160, 0, 1);
      this.moving = true;
    } else {
      this.moving = false;
      if (!(this.px != null && t - this.pt < 2.5) && !this.drag && t > this.lookT) {
        this.lookT = t + 0.7 + Math.random() * 2.3;
        const r = Math.random();
        if (r < 0.4) {
          const F = this.orbit ? { x: this.yx + S / 2, y: this.yy + S / 2 } : this.focusPt();
          if (F) {
            const dx = F.x - (cx + S / 2);
            const dy = F.y - (this.cy + S / 2);
            const q = Math.hypot(dx, dy) || 1;
            this.tx = dx / q;
            this.ty = dy / q;
          }
        } else if (r < 0.85) {
          const a = Math.random() * Math.PI * 2;
          const m = 0.6 + Math.random() * 0.4;
          this.tx = Math.cos(a) * m;
          this.ty = Math.sin(a) * m;
        } else this.tx = this.ty = 0;
      }
    }

    // Sizes: each square grows and shrinks as it pleases; joined they share one size.
    if (t > this.moodNext && !this.doze) {
      this.moodNext = t + 5 + Math.random() * 8;
      const pick = [1, 1, 1, 0.8, 0.9, 1.2, 1.35, 1.5][Math.floor(Math.random() * 8)];
      this.mood = pick > 1 && this.hitsC(cx, this.cy, pick, this.shields(), 4) ? 1 : pick;
    }
    let cT = this.mood;
    let yT = H.alone
      ? H.fill * (1 + 0.035 * Math.sin(t * 1.1) + (t - this.leftAt < 0.5 ? 0.12 * Math.sin((Math.PI * (t - this.leftAt)) / 0.5) : 0))
      : H.hs * (1 + 0.03 * Math.sin(t * 0.55));
    if (this.merge) {
      if (this.merge.kind === "stage") cT = yT = this.stageSc ?? (innerWidth < 700 ? 2.6 : 3.4);
      else if (this.merge.kind === "home") {
        yT = H.hs;
        cT = this.merged || Math.hypot(cx - this.yx, this.cy - this.yy) < 140 ? H.hs : Math.max(H.hs, Math.min(1, this.mood));
      } else if (this.merged) cT = yT = ({ listen: 1.2, think: 1.15, nod: 1.1, joy: 1.45 } as Partial<Record<LivelyState, number>>)[this.st] ?? 1.08;
      else {
        yT = 1.12;
        cT = Math.max(1, this.mood);
      }
    } else {
      if (this.st === "perk" || this.st === "flag") cT = 1.15;
      if (this.st === "flip") cT = 1.25;
      if (this.st === "loop") cT = 1.3;
      if (this.st === "ponder") cT = 1.05;
      if (this.doze) cT = 0.8;
      if (this.drag) cT = 1.2;
      if (t - this.nudged < 1.4) cT = 0.75;
      if (this.st === "bounce" || this.st === "joy") cT = 1.3;
      if (this.orbit) cT = 0.9 + 0.25 * (0.5 + 0.5 * Math.sin(t * 0.9));
    }
    const TL = this.topLimit();
    // Near the top bar he shrinks rather than overlap it.
    if (this.merge?.kind !== "stage") cT = Math.min(cT, Math.max(0.55, ((this.cy + S / 2 - TL) * 2) / S));
    this.csv += (42 * (cT - this.cs) - 8 * this.csv) * dt;
    this.cs += this.csv * dt;
    this.ysv += (60 * (yT - this.ys) - 10 * this.ysv) * dt;
    this.ys += this.ysv * dt;
    {
      const lift = this.st === "loop" ? 40 : this.st === "flip" || this.st === "joy" || this.st === "bounce" ? 12 : 0;
      if (!this.drag && this.merge?.kind !== "stage") {
        const vt = this.cy + S / 2 - (S * this.cs) / 2 - lift;
        if (vt < TL) {
          this.cy += (TL - vt) * Math.min(1, dt * 16);
          if (this.cvy < 0) this.cvy *= Math.max(0, 1 - dt * 14);
          if (this.gy < TL + 4) this.gy = TL + 4;
        }
      }
      if (this.merge?.kind !== "stage" && this.yy + S / 2 - (S * this.ys) / 2 < TL) this.yy = TL - S / 2 + (S * this.ys) / 2;
    }

    // Retiring: once docked and settled, the bar mark takes over (eyes close first for Quiet).
    if (
      this.retire &&
      this.merged &&
      Math.abs(this.cs - H.hs) < 0.03 &&
      Math.abs(this.ys - H.hs) < 0.03 &&
      this.join > 0.97 &&
      Math.hypot(this.cvx, this.cvy) < 25
    ) {
      if (this.retire === "quiet" && !this.closeT) this.closeT = t;
      if (this.retire !== "quiet" || t - (this.closeT ?? t) > 0.36) {
        const mode = this.retire;
        this.retire = null;
        this.closeT = null;
        this.cx = null;
        this.merge = null;
        this.merged = false;
        this.stop();
        this.host.retired(mode);
        return "retired";
      }
    }

    this.draw(t);
    const HS = Math.max(48, S * this.cs);
    hit.style.width = hit.style.height = `${HS}px`;
    hit.style.transform = `translate(${f(cl(cx + S / 2 - HS / 2, 2, innerWidth - HS - 2))}px,${f(cl(this.cy + S / 2 - HS / 2, 2, innerHeight - HS - 2))}px)`;
    hit.toggleAttribute("data-edge", cx < 0 || cx > innerWidth - S);
  }

  /* ---------- drawing ---------- */

  private draw(t: number) {
    // eslint-disable-next-line @typescript-eslint/no-this-alias -- short name for the drawing math, as in the prototype
    const L = this;
    const cx0 = L.cx!;
    const S = L.S;
    const Sc = S * L.cs;
    const Sy = S * L.ys;
    const YX = L.yx + S / 2 - Sy / 2;
    const YY = L.yy + S / 2 - Sy / 2;
    const k = Sc / 52;
    const R = 12 * k;
    const Ry = (12 * Sy) / 52;
    const G = (6 * Math.min(Sc, Sy)) / 52;
    const e = t - L.t0;
    let bx = 0;
    let by = 0;
    let sy = 1;
    let idea = 0;
    let ring = 0;
    let happy = false;
    let think = false;
    let spin = 0;
    let perk = 0;
    let ponder = 0;
    let burst = 0;
    let alarm = 0;
    let flT = 0;
    if (!L.drag) by = Math.sin(t * (L.doze ? 0.9 : 2.2)) * (L.doze ? 0.8 : 1.5) * (1 - L.join);
    const done = () => {
      L.st = "rest";
    };
    if (L.merged) {
      const [ox, oy] = L.offset(L.th);
      const q = Math.hypot(ox, oy) || 1;
      if (L.st === "listen") {
        bx += (-ox / q) * 2.2 * k;
        by += (-oy / q) * 2.2 * k;
        idea = 0.5 + 0.35 * (0.5 + 0.5 * Math.sin(t * 6));
      } else if (L.st === "think") {
        idea = 0.42;
        think = true;
      } else if (L.st === "rest" && L.merge?.kind === "stage") {
        idea = 1;
        by += Math.sin(t * 1.6) * 1.5 * k;
      } else if (L.st === "flag") {
        by -= 5 * k * Math.sin(Math.PI * cl(e / 0.5));
        alarm = 1;
        flT = 1;
        if (e > 2.9) done();
      } else if (L.st === "nod") {
        const s = Math.sin(Math.PI * cl(e / 0.5));
        by += 3 * k * s;
        sy = 1 - 0.04 * s;
        if (e > 0.6) done();
      } else if (L.st === "joy") {
        by -= Math.max(0, Math.sin(Math.PI * cl(e / 0.55))) * 10 * k + Math.max(0, Math.sin(Math.PI * cl((e - 0.6) / 0.4))) * 5 * k;
        happy = e < 1.8;
        idea = e < 0.2 ? 0 : e < 1.6 ? Math.min(1.12, 1 + 0.12 * Math.sin(Math.PI * cl((e - 0.2) / 0.3))) : cl(1 - (e - 1.6) / 0.3);
        ring = e > 0.2 && e < 0.9 ? 1 - (e - 0.2) / 0.7 : 0;
        if (e > 2.1) done();
      } else if (L.st !== "rest" && e > 2.2) done();
    } else {
      if (L.st === "bounce") {
        by -= 10 * Math.max(0, Math.sin(Math.PI * cl(e / 0.4)));
        if (e > 0.45) done();
      } else if (L.st === "sad") {
        const q = cl(e / 0.3) * (e < 1.4 ? 1 : cl(1 - (e - 1.4) / 0.3));
        by += 5 * q;
        sy = 1 - 0.06 * q;
        L.ty = 0.9;
        if (e > 1.8) done();
      } else if (L.st === "joy") {
        by -= 12 * Math.max(0, Math.sin(Math.PI * cl(e / 0.5)));
        happy = e < 1;
        if (e > 0.6) done();
      } else if (L.st === "flip") {
        const q = cl(e / 0.6);
        spin = 360 * (q < 0.5 ? 2 * q * q : 1 - Math.pow(-2 * q + 2, 2) / 2);
        by -= 10 * Math.sin(Math.PI * q);
        happy = true;
        if (e > 0.8) done();
      } else if (L.st === "perk") {
        perk = 1;
        by -= 2;
        if (e > 0.9 && !L.sticky()) done();
      } else if (L.st === "flag") {
        const q = cl(e / 0.55);
        by -= 12 * Math.sin(Math.PI * q);
        spin = (1 - q) * 12 * Math.sin(e * 30);
        alarm = 1;
        flT = 1;
        if (e > 2.9) done();
      } else if (L.st === "ponder") {
        ponder = 1;
        spin = 7 * Math.sin(t * 2.4);
        if (e > 0.6 && !L.host.thinking()) done();
      } else if (L.st === "loop") {
        const a = 2 * Math.PI * cl(e / 0.8);
        bx += 20 * Math.sin(a);
        by -= 20 * (1 - Math.cos(a));
        happy = e < 1.5;
        burst = e > 0.55 && e < 1.35 ? (e - 0.55) / 0.8 : 0;
        if (e > 1.5) done();
      } else if (L.st === "listen" || L.st === "think" || L.st === "nod" || L.st === "wake") {
        // Shared states have no solo pose; they settle at once.
        if (e > 0.6) done();
      }
      if (L.drag) sy = 1.06;
    }
    sy *= 1 + cl(Math.abs(L.cvy) / 2200, 0, 0.06);
    L.fl += (flT - L.fl) * Math.min(1, L.dt * 10);

    const cw = Sc * (2 - sy) * 0.5 + Sc * 0.5;
    const ch = Sc * sy;
    const cx = cx0 + bx + S / 2 - cw / 2;
    const cy = L.cy + by + S / 2 + Sc / 2 - ch;
    const ix = Math.max(YX, cx);
    const iy = Math.max(YY, cy);
    const iw = Math.min(YX + Sy, cx + cw) - ix;
    const ih = Math.min(YY + Sy, cy + ch) - iy;
    const over = iw > 1 && ih > 1;
    // Banking and stretch along the way he flies.
    const spd = Math.hypot(L.cvx, L.cvy);
    const va = (Math.atan2(L.cvy, L.cvx) * 180) / Math.PI;
    const stretch = cl(spd / 1100, 0, 0.2) * (1 - L.join);
    const mx = cx + cw / 2;
    const my = cy + ch / 2;
    const tilt =
      spin +
      (cl(L.cvx / 24, -18, 18) + (L.drag ? Math.sin(t * 9) * 5 : 0) + (spd < 60 && !L.drag ? (L.doze ? 0.8 : 2.5) * Math.sin(t * (L.doze ? 0.7 : 1.3) + L.ph) : 0)) *
        (1 - L.join);
    const rot = `translate(${f(mx)} ${f(my)}) rotate(${f(tilt)}) rotate(${f(va)}) scale(${(1 + stretch).toFixed(3)} ${(1 - stretch * 0.55).toFixed(3)}) rotate(${f(-va)}) translate(${f(-mx)} ${f(-my)})`;
    const YR = `x="${f(YX)}" y="${f(YY)}" width="${f(Sy)}" height="${f(Sy)}" rx="${f(Ry)}"`;
    const CR = `x="${f(cx)}" y="${f(cy)}" width="${f(cw)}" height="${f(ch)}" rx="${f(R)}" transform="${rot}"`;
    const ysq = `<rect ${YR} fill="url(#lvY)"/><rect ${YR} fill="url(#lvH)"/>`;
    const csq = `<rect ${CR} fill="url(#lvC)"/><rect ${CR} fill="url(#lvH)"/>`;
    let s: string;
    if (over) {
      s =
        `<defs>${markDefs("lv")}<mask id="lvm" maskUnits="userSpaceOnUse" x="0" y="0" width="${innerWidth}" height="${innerHeight}"><rect width="${innerWidth}" height="${innerHeight}" fill="#fff"/>` +
        `<rect x="${f(ix - G)}" y="${f(iy - G)}" width="${f(iw + 2 * G)}" height="${f(ih + 2 * G)}" rx="${f(Math.min(R, Ry))}" fill="#000"/></mask></defs><g mask="url(#lvm)">${ysq}${csq}</g>`;
      if (idea > 0.02) {
        const a = iw * idea * IDEA_K;
        const b = ih * idea * IDEA_K;
        const IR = `x="${f(ix + iw / 2 - a / 2)}" y="${f(iy + ih / 2 - b / 2)}" width="${f(a)}" height="${f(b)}" rx="${f(Math.min(6 * k, a * 0.28))}"`;
        s += `<rect ${IR} fill="var(--ink)"/><rect ${IR} fill="url(#lvH)"/>`;
      }
      if (think) {
        s += `<rect x="${f(ix + 0.5)}" y="${f(iy + 0.5)}" width="${f(iw - 1)}" height="${f(ih - 1)}" rx="${f(5 * k)}" fill="none" stroke="var(--ink)" stroke-width="1.2" stroke-dasharray="2.5 2.5" stroke-dashoffset="${f(-t * 12)}"/>`;
      }
      if (ring > 0) {
        const g = (1 - ring) * 10 * k;
        s += `<rect x="${f(ix - g)}" y="${f(iy - g)}" width="${f(iw + 2 * g)}" height="${f(ih + 2 * g)}" rx="${f(7 * k)}" fill="none" stroke="var(--ink)" stroke-width="1.4" opacity="${f(ring)}"/>`;
      }
    } else s = `<defs>${markDefs("lv")}</defs>${ysq}${csq}`;

    // His eyes sit on the side away from your square, and never look into the cut-out.
    const near = Math.hypot(cx0 - L.yx, L.cy - L.yy) < S * 1.9 * Math.max(L.cs, L.ys);
    const sx = near ? (cx0 >= L.yx ? 1 : -1) : 1;
    const syy = near ? (L.cy <= L.yy ? -1 : 1) : -1;
    let gx = L.gazeX;
    let gy = L.gazeY;
    const gm = Math.hypot(gx, gy);
    if (gm > 1) {
      gx /= gm;
      gy /= gm;
    }
    L.eo += ((over ? 1 : 0) - L.eo) * Math.min(1, L.dt * 7);
    const eo = L.eo;
    gx = lerp(gx, sx > 0 ? Math.max(gx, -0.15) : Math.min(gx, 0.15), eo);
    gy = lerp(gy, syy < 0 ? Math.min(gy, 0.15) : Math.max(gy, -0.15), eo);
    const bxE = lerp(0.5, 0.5 + 0.12 * sx, eo);
    const byE = lerp(0.47, 0.5 + 0.12 * syy, eo);
    const open = (L.doze ? 0.08 : L.blink > 0 ? 0.12 : 1) * (L.closeT ? Math.max(0.04, 1 - (t - L.closeT) / 0.32) : 1);
    const ex = cx + cw * bxE + gx * Sc * 0.17;
    const ey = cy + ch * byE + gy * Sc * 0.17;
    const eyeColor = L.host.eyeColor();
    s += `<g transform="${rot}">${eyesSvg(happy ? "happy" : "open", ex, ey, Sc * 0.14, Sc, eyeColor, open * (perk || alarm ? 1.25 : 1))}</g>`;

    const ccx = cx + cw / 2;
    const ccy = cy + ch / 2;
    if (perk) {
      // Listening: a dashed halo.
      const pd = Sc * 0.16 + Sc * 0.06 * Math.sin(t * 6);
      s += `<rect x="${f(cx - pd)}" y="${f(cy - pd)}" width="${f(cw + 2 * pd)}" height="${f(ch + 2 * pd)}" rx="${f(R + pd * 0.6)}" fill="none" stroke="var(--comp)" stroke-width="1.6" stroke-dasharray="4 4" stroke-dashoffset="${f(-t * 20)}" opacity="${f(0.45 + 0.25 * Math.sin(t * 6))}"/>`;
    }
    if (ponder) {
      // Thinking: a tiny idea square orbits him.
      const a = t * 3.2;
      const q = Sc * 0.16;
      s += `<rect x="${f(ccx + Math.cos(a) * Sc * 0.85 - q / 2)}" y="${f(ccy + Math.sin(a) * Sc * 0.85 - q / 2)}" width="${f(q)}" height="${f(q)}" rx="${f(q * 0.3)}" fill="var(--ink)"/>`;
    }
    if (burst > 0) {
      for (let i = 0; i < 4; i++) {
        const a = Math.PI / 4 + (i * Math.PI) / 2;
        const r = Sc * (0.55 + burst * 1.1);
        const q = Sc * 0.2 * (1 - burst * 0.5);
        s += `<rect x="${f(ccx + Math.cos(a) * r - q / 2)}" y="${f(ccy + Math.sin(a) * r - q / 2)}" width="${f(q)}" height="${f(q)}" rx="${f(q * 0.3)}" fill="${i % 2 ? "var(--you)" : "var(--ink)"}" opacity="${f(1 - burst)}"/>`;
      }
    }
    if (L.fl > 0.03) {
      const kk = Sc / 52;
      const px = cx + cw * 0.8;
      const top = cy - 28 * kk * L.fl;
      const wv = Math.sin(t * 9) * 2.4 * kk;
      const fw = 18 * kk * L.fl;
      const fh = 12 * kk;
      s +=
        `<g transform="${rot}"><path d="M${f(px)} ${f(cy + 3 * kk)}V${f(top)}" stroke="var(--ink)" stroke-width="${f(2.4 * kk)}" stroke-linecap="round"/>` +
        `<path d="M${f(px)} ${f(top)}Q${f(px + fw / 2)} ${f(top - wv)} ${f(px + fw)} ${f(top + wv * 0.6)}V${f(top + fh + wv * 0.6)}Q${f(px + fw / 2)} ${f(top + fh - wv)} ${f(px)} ${f(top + fh)}Z" fill="#d6453d"/></g>`;
    }
    if (L.doze) {
      s += `<text x="${f(cx + cw + 2)}" y="${f(cy - 2 + Math.sin(t * 1.3) * 2)}" font-family="var(--font-geist-mono), monospace" font-size="${f(Sc * 0.32)}" fill="var(--ink)" opacity="${f(0.35 + 0.25 * Math.sin(t * 1.3))}">z</text>`;
    }
    L.host.overlay.innerHTML = s;
  }
}
