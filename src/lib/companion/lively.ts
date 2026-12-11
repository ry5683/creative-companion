/**
 * Lively: the companion square floats free around the app. Ported from the
 * prototype's Lively engine (v40: `move()`, `draw()`, `choose()`, `fly()`,
 * `react()`, `homeY()`, `point()`, `holdStill()`, `stepAside()` and the
 * speech bubble's placement), with the helper pet's quirks, mood glow and
 * dim, shapes and waiting for room (v29 to v36, see pet.ts).
 *
 * - He flies on curved paths with banking, stretch, hover drift and the odd
 *   loop, and picks his own resting spots, never on photos, text, buttons or
 *   the bars. On phones he can peek in from the screen edges.
 * - Your tab waits in the bar's nest: it fills the box while he's away,
 *   breathing and leaning toward him, and shrinks as he comes to dock.
 * - He circles your tab, docks with it for a while, or joins it on the
 *   nearest diagonal to react together; alone he reacts where he is (flip,
 *   perk, ponder, loop, droop, flag).
 * - When everything's approved, the pair rushes to center stage, grows big
 *   and plays the idea-born moment, then flies back down into the bar.
 * - He dozes after 35 s idle (only breathing), gets curious about the
 *   pointer, holds still while it rests on him (so he's easy to tap), and can
 *   be dragged. Only a really fast swipe straight through him knocks him.
 * - Tips: he flies beside the spot a tip is about, and the bubble opens once
 *   he has landed. While it's open he holds still so it can be read. He may
 *   cover anything except the highlighted spot; if that ends up under him
 *   (scrolling), he steps aside by the smallest amount. The bubble sits on
 *   whichever side of him covers the least, never on the spot, and stays
 *   with him. What's left waits as a red count on him.
 * - With no room for him and what he has to say, he holds it (a little note
 *   with typing dots) until there is; tapping him shows it anyway.
 * - Mood: a burst and a glow in his color when he's happy, a dim when he's
 *   sad. Under that, his longer feelings (feelings.ts): brows when he's
 *   grumpy or hurt, a blush when he's fond, a puffed-up float when he's
 *   proud, extra wiggle when he's playful, and a "hmph" when nudged while
 *   grumpy. All of it is body language only, never his help.
 *
 * Browser only. The overlay SVG and the hit button belong to the caller.
 *
 * The engine is one class (LivelyEngine), split into marked sections ("---------- reactions ----------"): life cycle
 * (start, stop, switching modes), reactions, tips and the speech bubble, the page around him (what
 * he must not cover), choosing where to go, input (pointer, drag, swipe), the frame (one step of
 * movement, run every animation frame), and drawing.
 */

import { IDEA_K, PAIR_D, wavesGlyph } from "../mark";
import { clamp as cl, lerp, markDefs, type CompanionState } from "./face";
import { companionHasLashes } from "../look";
import { browsSvg, eyesSvg, lookFor } from "./eyes";
import { burstAt, expressionNow, feelFor, moodNow, MoodColors, readFreeSpirit, setCompanionExpression } from "./mood";
import { feelingsNow, noteFeeling, type Feelings } from "./feelings";
import { Pet, puffSvg, QUIRK, quirkPose, spiralEyes, waitPose, type Pose } from "./pet";
import { findSpot } from "./tips";
import { youAway } from "./visit";
import { placeGuide, type GuidePlace } from "./beside";
import { TAP_S, noteTapContact, tapPoint, tapReach, tapSquash, tapVector } from "./tap";
import { onPageScroll, pageScrollY, scrollPageBy } from "../pageScroll";
import { reduceMotion, stretchesFor } from "../access";
import { flightTilt, frontMatrix, glassChip, glassSlab, mapPts, mixTilt, pathPts, REST, roundRectPts } from "./glass";

export type Personality = "curious" | "easy" | "playful";
/** His own reactions in Lively, besides the shared ones. */
export type LivelyState = CompanionState | "flip" | "perk" | "ponder" | "loop" | "yawn" | "sneeze" | "bigsneeze" | "hiccup" | "shake" | "dizzy" | "adore" | "poof" | "tap";

type Rect = { left: number; right: number; top: number; bottom: number };
type Merge = { kind: "meet" | "home" | "stage"; state: LivelyState; until: number; hold: number };
type Task = { sel: string; until: number };
/**
 * "He becomes the box" (the Tour look): a tip's journey. puzzle: a surprised
 * jingle by the spot; go: he flies to the left end of where the box will be,
 * above the bar; settle: he eases to the resting angle; open: he has stretched
 * into the box; close: the words fade into him and he shrinks back; hold: he
 * stays still a second before he moves again.
 */
type TipBox = {
  phase: "puzzle" | "go" | "settle" | "open" | "close" | "hold";
  at: number;
  sel: string | null;
  box: { x: number; y: number; w: number; h: number } | null;
  /** When he set off (to the spot, then the bar). */
  since: number;
  /** A tip, or his work bar or a toast (lib/companion/status.ts): picks whether it stretches or fades (access stretchesFor). */
  part: "tip" | "work";
  /** A short toast in the middle, not the bar's full width. */
  small: boolean;
};
/** How long his stretch takes, opening and closing (shared with your tab's, see --stretch-ms in globals.css). */
export const STRETCH_S = 0.5;
/** The surprised jingle by the spot. */
const PUZZLE_S = 0.9;
/** Words fade into him before he shrinks back. */
const WORDS_OUT_S = 0.18;
type Bubble = {
  kind: "tip" | "msg";
  /** He has landed; the bubble may show. */
  ready: boolean;
  at: number;
  ms: number;
  until: number;
  x: number | null;
  y: number | null;
  side: string | null;
  fix: { x: number; y: number } | null;
  pull: number;
  pulls: number;
  below: boolean;
  /** Where it sits from him while you hover or focus it. */
  rx: number | null;
  ry: number | null;
};
type Path = { x0: number; y0: number; x1: number; y1: number; qx: number; qy: number; t0: number; dur: number; loop: { at: number; r: number; dir: number } | null };

/** What he must never rest on. The bars count too (see topLimit and dockTop). */
const SHIELD =
  "img,video,canvas,h1,h2,h3,h4,p,li,dt,dd,label,button,a,input,textarea,select,summary,table,form,[role=dialog],[role=menu],[data-companion-avoid]";
/**
 * Text he skips when looking for words to stay off: his own drawings and
 * bubble, and the two bars (they're kept clear as whole bands in shields()).
 */
const NOT_PAGE_TEXT = ".cc-lively-overlay,.cc-bubble,.cc-bubble-tail,.cc-born,[data-voice-dock],[data-top-bar]";

/**
 * Where every visible piece of text on the page is. SHIELD lists tags, but
 * plenty of words live in a plain <span> or <div> (the "SATURDAY · 0
 * WAITING" line, the "2 approved" pill), and he must not sit on those either.
 */
function textRects(W: number, H: number): Rect[] {
  const out: Rect[] = [];
  const range = document.createRange();
  const walk = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT, {
    acceptNode: (node) =>
      !node.nodeValue?.trim() || node.parentElement?.closest(NOT_PAGE_TEXT) ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT,
  });
  for (let node = walk.nextNode(); node; node = walk.nextNode()) {
    range.selectNodeContents(node);
    const r = range.getBoundingClientRect();
    // Tiny boxes are screen-reader-only text; the rest must be in the window.
    if (r.width < 2 || r.height < 2 || r.bottom < 0 || r.top > H || r.right < 0 || r.left > W) continue;
    out.push({ left: r.left, right: r.right, top: r.top, bottom: r.bottom });
  }
  return out;
}

/** What a bubble should rather not cover (the tip's own spot counts most). */
const IMPORTANT = "main h1,main h2,main img,main video,main textarea,main input,main [data-companion-focus],main [data-guide],[data-companion-avoid]";
/** What he likes to be near, on any page. */
const FOCUS = ["[data-companion-focus]", "main h1"];
const DIAG = [-Math.PI / 4, Math.PI / 4, (3 * Math.PI) / 4, (-3 * Math.PI) / 4];
/** Alone, he reacts with his own moves. */
const SOLO: Partial<Record<LivelyState, LivelyState>> = { nod: "flip", listen: "perk", think: "ponder", joy: "loop", happy: "flip", barrelroll: "barrelroll" };
/** How often he goes home, circles, or wanders, and how long he waits between whims. */
const WHIMS: Record<Personality, [number, number, number]> = { curious: [0.12, 0.3, 1], easy: [0.34, 0.44, 1.7], playful: [0.08, 0.52, 0.7] };

const f = (n: number) => n.toFixed(1);
/** An opacity, fine enough to fade smoothly. */
const o = (n: number) => n.toFixed(2);
/** Where the "tap to talk" glow last went, so it's only written when your tab moves. */
let hintAt = "";
function followHint(x: number, y: number, s: number, r: number) {
  const m = document.querySelector<HTMLElement>(".cc-voice-mark");
  if (!m) return;
  const b = m.getBoundingClientRect();
  const at = `${(x - b.left).toFixed(1)} ${(y - b.top).toFixed(1)} ${s.toFixed(1)} ${r.toFixed(1)}`;
  if (at === hintAt && m.hasAttribute("data-you-at")) return;
  hintAt = at;
  const [l, t, w, rr] = at.split(" ");
  m.style.setProperty("--you-l", `${l}px`);
  m.style.setProperty("--you-t", `${t}px`);
  m.style.setProperty("--you-s", `${w}px`);
  m.style.setProperty("--you-r", `${rr}px`);
  m.toggleAttribute("data-you-at", true);
}

/** How far the listening look (glow, ring, waves) has faded in, 0 to 1. */
const hearFade = { v: 0, at: 0 };
const now = () => performance.now() / 1000;
/** A bell's swing (degrees) at u from 0 to 1: side to side, smaller each time (the preview's "bell"). */
const BELL = [0, -16, 14, -11, 8, -5, 3, 0];
function bell(u: number) {
  const x = Math.max(0, Math.min(1, u)) * (BELL.length - 1);
  const i = Math.min(BELL.length - 2, Math.floor(x));
  const k = x - i;
  const e = 0.5 - 0.5 * Math.cos(Math.PI * k);
  return BELL[i] + (BELL[i + 1] - BELL[i]) * e;
}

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
  /** How many tips are waiting (his red badge). */
  pending: () => number;
  /** The speech bubble and its tail, drawn by the caller and placed here. */
  bubble: () => HTMLElement | null;
  tail: () => SVGSVGElement | null;
  /** The bubble ran out of time (a tip waits on his badge again). */
  bubbleDone: (kind: "tip" | "msg") => void;
  /** Tapping him; true when the caller handled it (reopening a tip). */
  poke: () => boolean;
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
  // Your tab.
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
  /** Your tab is settled in its box and follows it exactly (pinHome). */
  pinned = false;
  private pinAt: [number, number] | null = null;
  /** The box's top-left corner on screen, as home() last measured it. */
  private nestAt: [number, number] | null = null;
  /**
   * Pinned and alone, your tab is drawn inside its box (this SVG lives in
   * the nest) instead of on the overlay, so the browser moves the two as one.
   * On the overlay it trailed the box by a frame whenever the bar moved on its
   * own: a phone's toolbar sliding in or out at the end of a scroll, or the
   * rubber-band bounce at the top or bottom of the page, which the browser
   * animates without waiting for our next frame.
   */
  private nestSvg: SVGSVGElement | null = null;
  ph = Math.random() * 6;
  last = now();
  leftAt = -9;
  doze = false;
  drag: { ox: number; oy: number; sx: number; sy: number; moved: boolean; at: number } | null = null;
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

  task: Task | null = null;
  /** What he's pressing while he plays "tap" (the tour taps through the app). */
  private tapSel: string | null = null;
  bub: Bubble | null = null;
  /** Hovered or focused: the bubble's clock stops. */
  bubHold = false;
  /** The next tip, waiting for the box he is now to close first. */
  private queued: (() => void) | null = null;
  /** A tip he's turning into a box (see TipBox), or null. */
  tipBox: TipBox | null = null;
  /** 0 = his flight tilt, 1 = held at the shared resting angle (before, during and just after a stretch). */
  private restK = 0;
  edgeOut = 0;
  startedAt = 0;
  /** Quirks, shapes and waiting for room. */
  pet: Pet = new Pet(this);
  private moodCols = new MoodColors();
  /** His longer feelings, read again every second (they change slowly). */
  fe: Feelings = { grumpy: 0, hurt: 0, fond: 0, proud: 0, playful: 0 };
  private feAt = -9;
  private base = { you: "", comp: "", at: -9 };
  private imp: { t: number; r: DOMRect[] } = { t: -9, r: [] };

  private raf = 0;
  private lastFrame = 0;
  private timers: ReturnType<typeof setTimeout>[] = [];
  private off: (() => void)[] = [];

  constructor(public host: LivelyHost) {}

  /* ---------- life cycle ---------- */

  /** Starts flying. From the bar: he begins docked in the nest, hops and flies out. */
  start(from: "bar" | "welcome" | "page") {
    this.listen();
    this.startedAt = now();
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
    const S = (this.S = innerWidth < 700 ? 44 : 36);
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
    this.nestSvg?.remove();
    this.nestSvg = null;
    this.hideBubble();
    this.pet.stop();
    // The tap-to-talk glow goes back to its own spot (Calm and Quiet draw the whole mark there).
    document.querySelector(".cc-voice-mark")?.removeAttribute("data-you-at");
    hintAt = "";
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
    feelFor(s);
    if (s === "adore") noteFeeling("adore");
  }

  /**
   * An action happened. Alone he reacts where he is; when he's already
   * joined with your tab they react together. "stage" sends the pair to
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

  /* ---------- tips and the speech bubble ---------- */

  /**
   * A tip about the spot `sel`: he flies beside it (a flag if it's news),
   * and the bubble opens once he has landed, so it never moves while you
   * read it. Joined with your tab or being dragged, it opens at once.
   */
  point(sel: string | undefined, flag: boolean, ms = 10000, as: { part: "tip" | "work"; small: boolean } = { part: "tip", small: false }) {
    // Already a box: it closes first (words fade, he shrinks back), then he becomes the next one.
    const was = this.tipBox?.phase;
    if (was === "open" || was === "close") {
      this.closeBox();
      this.queued = () => this.point(sel, flag, ms, as);
      return;
    }
    this.queued = null;
    this.showBubble("tip", ms, false);
    if (this.cx == null) return;
    if (this.merge && !this.sticky()) {
      this.merge = null;
      this.merged = false;
    }
    this.doze = false;
    this.last = now();
    if (this.boxTips()) {
      // He becomes the box: a surprised jingle by the spot (if there is one), then off to the bar.
      if (this.merge && !this.sticky()) {
        this.merge = null;
        this.merged = false;
      }
      this.tipBox = { phase: "go", at: now(), sel: sel ?? null, box: null, since: now(), ...as };
      if (sel && !this.drag) {
        // First to the spot, where he gets puzzled (stepBox starts the jingle once he's there).
        this.task = { sel, until: now() + 12 };
        this.choose("task");
        this.tipBox.phase = "puzzle";
        this.tipBox.at = Infinity;
      }
      this.next = now() + 30;
      return;
    }
    if (this.merge || this.drag || !sel) {
      if (flag) this.go("flag");
      this.readyBubble();
      return;
    }
    this.task = { sel, until: now() + 12 };
    this.choose("task");
    this.next = now() + 12;
    this.go(flag ? "flag" : "perk");
    const t0 = now();
    const mine = this.bub;
    const wait = () => {
      // A newer tip took over: its own wait opens it.
      if (this.bub !== mine) return;
      if (this.path && now() - t0 < 2.2) return this.later(0.06, wait);
      this.readyBubble();
    };
    this.later(flag ? 0.52 : 0.45, wait);
  }

  /**
   * The tour presses something: he reaches over from where he hovers,
   * presses into it and comes back (tap.ts has the timing). Joined with
   * your tab or being dragged, he can't reach, and the tour's ripple
   * shows the press alone.
   */
  tap(sel: string) {
    if (this.cx == null || this.merged || this.drag) return;
    this.tapSel = sel;
    this.doze = false;
    this.last = now();
    this.go("tap");
  }

  /** A short line beside him. */
  sayLine(ms: number) {
    // A tip is open or on its way: it keeps the bubble.
    if (this.bub?.kind === "tip") return false;
    this.showBubble("msg", Math.max(ms, 1400), true);
    return true;
  }

  private showBubble(kind: "tip" | "msg", ms: number, ready: boolean) {
    const was = this.bub;
    this.bub = {
      kind,
      ready,
      at: now(),
      ms,
      until: now() + ms / 1000,
      x: was?.x ?? null,
      y: was?.y ?? null,
      side: was?.side ?? null,
      fix: null,
      pull: 0,
      pulls: 0,
      below: was?.below ?? false,
      rx: null,
      ry: null,
    };
    if (!was) this.bub.x = this.bub.y = null;
    this.bubHold = false;
    this.paintOn(false);
  }

  private readyBubble() {
    if (!this.bub) return;
    this.bub.ready = true;
    this.bub.at = now();
    this.bub.until = now() + this.bub.ms / 1000;
  }

  /** Puts the bubble away (it was answered, or closed). */
  hideBubble() {
    this.pet.resetWait();
    this.queued = null;
    if (this.tipBox) this.closeBox();
    if (!this.bub) return;
    this.bub = null;
    this.paintOn(false);
    this.tailPaint(null);
    if (this.task) this.task.until = Math.min(this.task.until, now() + 0.6);
  }

  private paintOn(on: boolean) {
    const b = this.host.bubble();
    if (!b) return;
    if (on) b.removeAttribute("data-box-gone");
    b.toggleAttribute("data-on", on);
    // Hidden, its buttons are out of reach of Tab and screen readers too.
    b.toggleAttribute("inert", !on);
  }

  /** While a tip is open he holds still so it can be read. */
  holdStill() {
    const b = this.tipBox;
    // On his way to the bar he flies; once there he holds still (no drift), so he lands exactly where the box goes.
    if (b && b.phase !== "puzzle" && (b.phase !== "go" || !this.path)) return true;
    return !!this.bub && this.bub.kind === "tip" && this.bub.ready && !this.merged && !this.drag;
  }

  /* ---------- he becomes the box ---------- */

  /** Tips turn him into a box above the bar (not during the tour, whose bubble walks you through the app). */
  private boxTips() {
    return !document.documentElement.hasAttribute("data-touring");
  }

  /** Where the box goes: lined up with the bar's edges, just above it, as tall as what it says. */
  private boxRect(): { x: number; y: number; w: number; h: number } {
    const bar = document.querySelector(".cc-bar")?.getBoundingClientRect();
    const left = bar && bar.width > 0 ? bar.left : 12;
    const right = bar && bar.width > 0 ? bar.right : innerWidth - 12;
    // Clear of the bar, and of your tab where it stands up out of the bar (phones).
    const nest = document.querySelector("[data-companion-nest]")?.getBoundingClientRect();
    const barTop = bar && bar.width > 0 ? bar.top : this.dockTop();
    const bottom = Math.min(barTop, nest && nest.width > 0 ? nest.top : barTop) - 12;
    const b = this.host.bubble();
    const card = b?.firstElementChild as HTMLElement | null;
    const w = Math.min(right - left, this.tipBox?.small ? 240 : 560);
    const x = left + (right - left - w) / 2;
    let h = 64;
    if (b && card) {
      // Measured as the box it will be (its width and padding), within this frame, so nothing paints in between.
      // Transitions are off while it's measured, or the card would start fading from the box's look into its own.
      const was = b.hasAttribute("data-box");
      if (!was) card.style.transition = "none";
      b.toggleAttribute("data-box", true);
      b.style.setProperty("--bw", `${f(w)}px`);
      b.style.setProperty("--bh", "0px");
      b.style.setProperty("--chip", `${f(this.S)}px`);
      h = Math.max(this.S + 24, Math.min(card.scrollHeight, innerHeight * 0.5));
      if (!was) {
        b.removeAttribute("data-box");
        void card.offsetWidth;
        card.style.transition = "";
      }
    }
    return { x, y: bottom - h, w, h };
  }

  /** Puts the box element where it goes, clipped to his chip (`grown` false) or open (true). */
  private paintBox(grown: boolean) {
    const b = this.host.bubble();
    const B = this.tipBox;
    if (!b || !B?.box) return;
    const { x, y, w, h } = B.box;
    const S = this.S;
    const r = (12 * S) / 52;
    b.style.transform = `translate(${f(x)}px,${f(y)}px)`;
    b.style.setProperty("--bw", `${f(w)}px`);
    b.style.setProperty("--bh", `${f(h)}px`);
    b.style.setProperty("--chip", `${f(S)}px`);
    b.style.setProperty("--cc-eye", this.host.eyeColor());
    b.style.setProperty("--clip", grown ? `inset(0 0 0 0 round 24px)` : `inset(12px ${f(w - 12 - S)}px ${f(h - 12 - S)}px 12px round ${f(r)}px)`);
  }

  /** One step of a tip's journey into the box and back (called every frame). */
  private stepBox() {
    const B = this.tipBox;
    if (!B || this.cx == null) {
      this.restK = Math.max(0, this.restK - this.dt * 1.4);
      return;
    }
    const t = now();
    const b = this.host.bubble();
    const still = reduceMotion();
    // Below "Full" (How much they stretch), or with Less motion, the box fades in and out instead of stretching.
    const fade = !stretchesFor(B.part);
    if (B.phase === "puzzle") {
      // Waiting to reach the spot: the jingle starts once he's there.
      if (B.at === Infinity) {
        if (!this.path || t - B.since > 2.2) B.at = t;
        return;
      }
      if (t - B.at < (still ? 0.2 : PUZZLE_S)) return;
      B.phase = "go";
      B.at = t;
    }
    if (B.phase === "go") {
      if (!B.box) {
        B.box = this.boxRect();
        this.task = null;
        this.orbit = null;
        this.mood = 1;
        // What the tip is about stays in sight above the box.
        const spot = B.sel ? findSpot(B.sel) : null;
        const sr = spot?.getBoundingClientRect();
        if (sr && sr.bottom > B.box.y - 16 && sr.top > this.topLimit()) {
          scrollPageBy({ top: Math.min(sr.bottom - (B.box.y - 16), sr.top - this.topLimit() - 8), behavior: still ? "auto" : "smooth" });
        }
        this.gx = B.box.x + 12;
        this.gy = B.box.y + 12;
        this.path = null;
        if (still) {
          this.cx = this.gx;
          this.cy = this.gy;
        } else this.fly("task");
      }
      const there = Math.hypot(this.cx - this.gx, this.cy - this.gy) < 3 && Math.hypot(this.cvx, this.cvy) < 40;
      if ((!this.path && there) || t - B.at > 3) {
        B.phase = "settle";
        B.at = t;
      }
      return;
    }
    // From here on he holds the resting angle.
    this.restK = Math.min(1, this.restK + this.dt * (still ? 99 : 5));
    if (B.phase === "settle") {
      if (t - B.at < (still ? 0 : 0.3) || this.restK < 0.98) return;
      // He stretches: the box starts as exactly his chip and grows to its full size.
      B.box = this.boxRect();
      this.gx = B.box.x + 12;
      this.gy = B.box.y + 12;
      this.readyBubble();
      if (!b) return;
      this.paintBox(false);
      b.removeAttribute("data-box-gone");
      b.toggleAttribute("data-box", true);
      b.toggleAttribute("data-still", fade);
      b.toggleAttribute("inert", false);
      void b.offsetWidth;
      requestAnimationFrame(() => {
        if (this.tipBox !== B) return;
        this.paintBox(true);
        b.toggleAttribute("data-on", true);
      });
      B.phase = "open";
      B.at = t;
      return;
    }
    if (B.phase === "close") {
      if (t - B.at > (fade ? 0.15 : WORDS_OUT_S + STRETCH_S)) {
        // Gone at once: without its box styles the bubble would show for a moment as a plain bubble while it fades.
        b?.toggleAttribute("data-box-gone", true);
        b?.removeAttribute("data-box");
        b?.removeAttribute("data-box-out");
        b?.removeAttribute("data-on");
        b?.toggleAttribute("inert", true);
        B.phase = "hold";
        B.at = t;
        // The next one was waiting: he goes straight on to it (no pause, he's already at the rest angle).
        const next = this.queued;
        if (next) {
          this.queued = null;
          this.tipBox = null;
          next();
        }
      } else if (t - B.at > WORDS_OUT_S && !fade) this.paintBox(false);
      return;
    }
    if (B.phase === "hold" && t - B.at > 1) {
      // Still for a second, then he eases back into his flight.
      this.tipBox = null;
      this.next = t + 2;
    }
  }

  /** The tip was answered or ran out: its words fade into him, then he shrinks back to himself. */
  private closeBox() {
    const B = this.tipBox;
    if (!B) return;
    const b = this.host.bubble();
    if (B.phase === "open") {
      B.phase = "close";
      B.at = now();
      b?.toggleAttribute("data-box-out", true);
    } else if (B.phase !== "close" && B.phase !== "hold") {
      // Closed before he got there: no box at all.
      this.tipBox = null;
      this.task = null;
    }
  }

  /** While he's the box (or turning into it), he isn't drawn on his own. */
  private inBox() {
    const p = this.tipBox?.phase;
    // Opening, he stays drawn until the box is on screen (it shows a frame later), so he never blinks out.
    if (p === "open") return now() - (this.tipBox?.at ?? 0) > 0.1 && !!this.host.bubble()?.hasAttribute("data-on");
    return p === "close";
  }

  private taskPt() {
    if (!this.task || now() > this.task.until) return null;
    const el = findSpot(this.task.sel);
    if (!el) return null;
    const r = el.getBoundingClientRect();
    if (r.bottom < 60 || r.top > innerHeight - 80) return null;
    return { x: r.left + r.width / 2, y: r.top + Math.min(r.height / 2, 80), r };
  }

  /** The spot a tip is about: the one thing he never covers. */
  private guardRect() {
    if (!this.task || now() > this.task.until) return null;
    const el = findSpot(this.task.sel);
    if (!el) return null;
    const r = el.getBoundingClientRect();
    if (r.width < 2 || r.bottom < 0 || r.top > innerHeight) return null;
    return r;
  }

  /** The size he's planned at beside a spot (his "perk" size, never smaller than the tap target). */
  private markSize() {
    return Math.max(48, this.S * 1.15);
  }

  /**
   * A tip about a spot: exactly where he hovers (right beside the spot) and
   * where his bubble goes (right beside him, never over him or the spot,
   * fully on screen). See beside.ts. Null when there's no spot on screen,
   * or he's busy with your tab or being dragged.
   */
  private plan(): GuidePlace | null {
    if (this.bub?.kind !== "tip" || this.drag || this.merge) return null;
    const R = this.guardRect();
    const bb = this.host.bubble()?.firstElementChild as HTMLElement | null;
    if (!R || !bb || !bb.offsetWidth) return null;
    const pad = 10;
    const spot = { left: R.left - pad, top: R.top - pad, right: R.right + pad, bottom: R.bottom + pad };
    const area = { left: 8, top: this.topLimit(), right: innerWidth - 8, bottom: this.dockTop() - 10 };
    return placeGuide(spot, { width: bb.offsetWidth, height: bb.offsetHeight }, area, this.markSize());
  }

  /** Where he flies for a plan: his own box (S wide) centered on the planned mark. */
  private planGoal(p: GuidePlace): [number, number] {
    const M = this.markSize();
    return [p.mark.x + M / 2 - this.S / 2, p.mark.y + M / 2 - this.S / 2];
  }

  /** If the spot ended up under him, he moves aside by the smallest amount. */
  private stepAside() {
    const R = this.guardRect();
    if (!R || this.cx == null) return false;
    const S = this.S;
    const sc = Math.max(1, this.cs);
    const TL = this.topLimit();
    const dk = this.dockTop() - 8;
    const free = (x: number, y: number) => x >= 8 && x <= innerWidth - S - 8 && y >= TL && y <= dk - S && !this.hitsC(x, y, sc, [R], 10);
    if (free(this.gx, this.gy) && free(this.cx, this.cy)) return false;
    for (let r = 14; r <= 420; r += 14) {
      let best: [number, number] | null = null;
      let bd = 1e9;
      for (let k = 0; k < 24; k++) {
        const a = (k / 24) * Math.PI * 2;
        const x = this.cx + Math.cos(a) * r;
        const y = this.cy + Math.sin(a) * r;
        if (!free(x, y)) continue;
        // Sideways beats up or down, so the bubble keeps its side.
        const d = Math.abs(Math.sin(a)) * 0.2;
        if (d < bd) {
          bd = d;
          best = [x, y];
        }
      }
      if (best) {
        [this.gx, this.gy] = best;
        this.path = null;
        this.orbit = null;
        this.fly("task");
        return true;
      }
    }
    return false;
  }

  private important() {
    const t = now();
    if (t - this.imp.t < 0.25) return this.imp.r;
    this.imp.t = t;
    this.imp.r = [...document.querySelectorAll(IMPORTANT)]
      .map((el) => el.getBoundingClientRect())
      .filter((r) => r.width && r.bottom > 0 && r.top < innerHeight);
    return this.imp.r;
  }

  /**
   * The bubble, each frame: above, below, right or left of him, whichever
   * covers least (the tip's spot counts most); the side it's on wins ties
   * so it doesn't flip. With no room beside him it takes a fixed free spot
   * and he flies over next to it, so they never drift apart.
   */
  private placeBubble(dt: number) {
    const B = this.bub;
    const b = this.host.bubble();
    if (!B || !b || this.cx == null) return;
    if (!B.ready) {
      this.paintOn(false);
      this.tailPaint(null);
      return;
    }
    const bb = b.firstElementChild as HTMLElement | null;
    if (!bb) return;
    const tip = B.kind === "tip";
    if (this.bubHold) B.until += dt;
    if (now() > B.until) {
      const kind = B.kind;
      this.hideBubble();
      this.host.bubbleDone(kind);
      return;
    }
    if (tip && this.tipBox) {
      // He is the box: it stays put above the bar; only its clock runs.
      const bar = b.querySelector<HTMLElement>("[data-bubble-time]");
      if (bar) bar.style.transform = `scaleX(${cl((B.until - now()) / (B.ms / 1000)).toFixed(3)})`;
      this.tailPaint(null);
      return;
    }
    if (tip) {
      this.last = now();
      this.doze = false;
      if (this.task) this.task.until = Math.max(this.task.until, now() + 0.5);
      this.next = Math.max(this.next, now() + 0.5);
    }
    const bar = b.querySelector<HTMLElement>("[data-bubble-time]");
    if (bar) bar.style.transform = `scaleX(${cl((B.until - now()) / (B.ms / 1000)).toFixed(3)})`;

    const S = this.S;
    const w = bb.offsetWidth;
    const h = bb.offsetHeight;
    const merged = this.merged;
    const ext = (S * (merged ? Math.max(this.cs, this.ys) : this.cs)) / 2;
    const cxm = this.cx + S / 2;
    const cym = this.cy + S / 2;
    const TL = this.topLimit();
    const dk = this.dockTop() - 10;
    const guard = tip ? this.guardRect() : null;
    const ov = (x: number, y: number, r: Rect) =>
      Math.max(0, Math.min(x + w, r.right) - Math.max(x, r.left)) * Math.max(0, Math.min(y + h, r.bottom) - Math.max(y, r.top));
    const onSpot = (x: number, y: number) => !!guard && ov(x, y, { left: guard.left - 10, right: guard.right + 10, top: guard.top - 10, bottom: guard.bottom + 10 }) > 0;
    const heldX = B.rx != null ? cl(cxm + B.rx, 8, Math.max(8, innerWidth - w - 8)) : 0;
    const heldY = B.ry != null ? cl(cym + B.ry, TL, Math.max(TL, dk - h)) : 0;
    // About a spot, the bubble always has its planned place (hovering it only stops its clock).
    const planned = tip && !!this.plan();
    if (this.bubHold && !planned && B.rx != null && B.ry != null && !onSpot(heldX, heldY)) {
      // Held: it keeps its place beside him and moves when he moves (never onto the spot).
      B.x = heldX;
      B.y = heldY;
    } else {
      let x: number;
      let y: number;
      let sd: string;
      const P = tip ? this.plan() : null;
      if (P) {
        // About a spot: the planned place beside him (never over him or the spot, always on screen).
        x = P.card.x;
        y = P.card.y;
        sd = P.card.y >= P.mark.y + this.markSize() ? "b" : P.card.y + h <= P.mark.y ? "a" : P.card.x > P.mark.x ? "r" : "l";
        B.fix = null;
      } else {
        const top = (merged ? Math.min(this.cy, this.yy) : this.cy) + S / 2 - ext - (this.st === "loop" ? 30 : 0);
        const bot = (merged ? Math.max(this.cy, this.yy) : this.cy) + S / 2 + ext;
        const IMP = this.important();
        const G = 14;
        const A = w * h;
        const cx_ = cl(cxm - w / 2, 12, innerWidth - w - 12);
        const cy_ = cl(cym - h / 2, TL, Math.max(TL, dk - h));
        const cand: [number, number, string][] = [
          [cx_, top - h - G, "a"],
          [cx_, bot + G, "b"],
          [cxm + ext + G, cy_, "r"],
          [cxm - ext - G - w, cy_, "l"],
        ];
        let best = { x: cand[0][0], y: cand[0][1], sd: "a", sc: Infinity };
        for (const [x, y, sd] of cand) {
          let sc = 0;
          if (x < 8 || x + w > innerWidth - 8 || y < TL || y + h > dk) sc += 1e8;
          // Never on the spot itself.
          if (onSpot(x, y)) sc += 1e8;
          for (const r of IMP) if (r !== guard) sc += ov(x, y, r);
          sc += A * (sd === "a" ? 0 : sd === "b" ? 0.03 : 0.06);
          if (sd === B.side) sc -= A * (this.holdStill() && b.hasAttribute("data-on") ? 0.9 : 0.12);
          if (sc < best.sc) best = { x, y, sd, sc };
        }
        x = best.x;
        y = best.y;
        sd = best.sd;
        if (best.sc >= 1e8) {
          if (B.fix && onSpot(B.fix.x, B.fix.y)) B.fix = null;
          if (!B.fix) {
            // A free place above or below him, the side clear of the spot first.
            const above = { x: cx_, y: cl(top - G - h, TL, Math.max(TL, dk - h)) };
            const below = { x: cx_, y: cl(bot + G, TL, Math.max(TL, dk - h)) };
            const clear = (p: { x: number; y: number }) => !onSpot(p.x, p.y);
            const up = top - G - TL >= dk - (bot + G);
            const [first, second] = up ? [above, below] : [below, above];
            B.fix = clear(first) ? first : clear(second) ? second : guard && guard.top - TL > dk - guard.bottom ? { x: cx_, y: cl(guard.top - 10 - G - h, TL, dk - h) } : { x: cx_, y: cl(guard ? guard.bottom + 10 + G : bot + G, TL, Math.max(TL, dk - h)) };
          }
          x = B.fix.x;
          y = B.fix.y;
          const gx = Math.max(x - cxm, 0, cxm - (x + w));
          const gy = Math.max(y - cym, 0, cym - (y + h));
          const inside = gx === 0 && gy === 0;
          if ((inside || Math.hypot(gx, gy) > ext + 36) && !this.drag && !merged && now() - B.pull > 0.8 && B.pulls < (this.holdStill() ? 1 : 99)) {
            B.pull = now();
            B.pulls++;
            let ty = y + h + 12;
            let tx = cl(cxm - S / 2, x, x + w - S);
            if (ty + S > dk) {
              ty = y - S - 12;
              if (ty < TL) {
                ty = cl(y + h / 2 - S / 2, TL, dk - S);
                tx = x + w + 12 + S < innerWidth ? x + w + 12 : x - S - 12;
              }
            }
            this.gx = cl(tx, 8, innerWidth - S - 8);
            this.gy = cl(ty, TL, innerHeight - S - 8);
            this.path = null;
            this.fly("task");
          }
        } else B.fix = null;
      }
      B.side = sd;
      // Whatever happens, the whole bubble stays on screen, between the bars.
      x = cl(x, 8, Math.max(8, innerWidth - w - 8));
      y = cl(y, TL, Math.max(TL, dk - h));
      if (this.roomFor(B, b, bb, x, y, w, h, guard, TL, dk, dt) === "wait") return;
      if (B.x == null || B.y == null) {
        B.x = x;
        B.y = y;
      } else {
        const a = 1 - Math.exp(-dt * 16);
        B.x += (x - B.x) * a;
        B.y += (y - B.y) * a;
      }
      const below = sd === "b";
      if (below !== B.below) {
        B.below = below;
        b.toggleAttribute("data-below", below);
      }
      B.rx = B.x - cxm;
      B.ry = B.y - cym;
    }
    b.style.setProperty("--tx", `${f(cl(cxm - B.x!, 18, w - 18))}px`);
    b.style.transform = `translate(${f(B.x!)}px,${f(B.y!)}px)`;
    if (!b.hasAttribute("data-on")) this.paintOn(true);
    this.tailPaint({ x: B.x!, y: B.y!, w, h, cx: cxm, cy: cym, ext });
  }

  /**
   * Is there really room for him and what he wants to say? If not (the
   * bubble is wider than the screen or taller than the space between the
   * bars, the fixed spot can't hold both, or it would cover most of the spot
   * it's about), he hides it after a moment and holds a little note until
   * there's room for half a second. Short lines give up after 4 s.
   */
  private roomFor(B: Bubble, b: HTMLElement, bb: HTMLElement, x: number, y: number, w: number, h: number, guard: DOMRect | null, TL: number, dk: number, dt: number) {
    const P = this.pet;
    const tip = B.kind === "tip";
    const avH = dk - TL;
    const me = this.S * Math.max(this.cs, this.ys);
    let fit = w <= innerWidth - 16 && h <= avH && !(tip && bb.scrollHeight > bb.clientHeight + 4 && bb.scrollHeight > avH - me - 20);
    if (fit && B.fix) fit = avH >= h + me + 20 || innerWidth - w - 24 >= me + 12;
    if (fit && guard && guard.bottom > TL && guard.top < dk) {
      const sa = Math.max(1, (Math.min(guard.right, innerWidth) - Math.max(guard.left, 0)) * (Math.min(guard.bottom, dk) - Math.max(guard.top, TL)));
      const ov = Math.max(0, Math.min(x + w, guard.right) - Math.max(x, guard.left)) * Math.max(0, Math.min(y + h, guard.bottom) - Math.max(y, guard.top));
      if (ov > 0.35 * sa) fit = false;
    }
    // A tour bubble never waits for room: the person can't go on without reading the stop (it keeps the least-covering spot on screen).
    if (tip && document.documentElement.hasAttribute("data-touring")) fit = true;
    const t = now();
    if (fit || P.force) {
      P.nofit = 0;
      if (!P.fitT) P.fitT = t;
    } else {
      P.fitT = 0;
      if (!P.nofit) P.nofit = t;
    }
    const wait = P.force ? false : P.wait ? !(P.fitT && t - P.fitT > 0.5) : !!(P.nofit && t - P.nofit > 0.25);
    if (wait !== P.wait) {
      P.setWait(wait);
      if (!wait) {
        // Room again: it pops back beside him.
        B.x = B.y = null;
        this.paintOn(false);
      }
    }
    if (!P.wait) return "ok";
    B.until += dt;
    if (b.hasAttribute("data-on")) this.paintOn(false);
    this.tailPaint(null);
    if (!tip && t - P.waitAt > 4) {
      this.hideBubble();
      this.host.bubbleDone("msg");
    }
    return "wait";
  }

  /** The tail: a soft curved wedge from the bubble's edge to his body. */
  private tailPaint(at: { x: number; y: number; w: number; h: number; cx: number; cy: number; ext: number } | null) {
    const el = this.host.tail();
    if (!el) return;
    if (!at) {
      el.removeAttribute("data-on");
      return;
    }
    const { x: bx, y: by, w, h, cx, cy, ext } = at;
    const R = 14;
    const dx = cx < bx ? bx - cx : cx > bx + w ? cx - (bx + w) : 0;
    const dy = cy < by ? by - cy : cy > by + h ? cy - (by + h) : 0;
    let p1: [number, number];
    let p2: [number, number];
    let bm: [number, number];
    if (dy >= dx) {
      const py = cy > by + h / 2 ? by + h - 1.5 : by + 1.5;
      const px = cl(cx, bx + R + 9, bx + w - R - 9);
      p1 = [px - 9, py];
      p2 = [px + 9, py];
      bm = [px, py];
    } else {
      const px = cx > bx + w / 2 ? bx + w - 1.5 : bx + 1.5;
      const py = cl(cy, by + R + 9, by + h - R - 9);
      p1 = [px, py - 9];
      p2 = [px, py + 9];
      bm = [px, py];
    }
    const vx = cx - bm[0];
    const vy = cy - bm[1];
    const len = Math.hypot(vx, vy);
    if (len < ext + 10) {
      el.removeAttribute("data-on");
      return;
    }
    const ux = vx / len;
    const uy = vy / len;
    const tip: [number, number] = [cx - ux * (ext + 4), cy - uy * (ext + 4)];
    const nx = -uy;
    const ny = ux;
    const bend = Math.min(14, (len - ext - 4) * 0.16);
    const c1 = [p1[0] + (tip[0] - p1[0]) * 0.55 + nx * bend, p1[1] + (tip[1] - p1[1]) * 0.55 + ny * bend];
    const c2 = [p2[0] + (tip[0] - p2[0]) * 0.55 + nx * bend * 0.6, p2[1] + (tip[1] - p2[1]) * 0.55 + ny * bend * 0.6];
    const P = (q: number[]) => `${f(q[0])} ${f(q[1])}`;
    const d = `M${P(p1)} Q${P(c1)} ${P(tip)} Q${P(c2)} ${P(p2)}`;
    el.innerHTML = `<path class="cc-bubble-tail-fill" d="${d}Z"/><path class="cc-bubble-tail-edge" d="${d}"/>`;
    el.setAttribute("data-on", "");
  }

  /* ---------- the page around him ---------- */

  topLimit() {
    // The lowest top bar on screen (a hidden one measures 0): the app's, or the landing page's own header.
    let bottom = 0;
    document.querySelectorAll("[data-top-bar]").forEach((bar) => (bottom = Math.max(bottom, bar.getBoundingClientRect().bottom)));
    return bottom + 6;
  }

  private dockTop() {
    const dock = document.querySelector("[data-voice-dock]");
    return dock ? dock.getBoundingClientRect().top : innerHeight;
  }

  shields(): Rect[] {
    const out: Rect[] = [];
    const H = innerHeight;
    const W = innerWidth;
    const bubble = this.host.bubble();
    document.querySelectorAll(SHIELD).forEach((el) => {
      // Not himself, and not his own speech bubble (it moves with him).
      if (el === this.host.hit || bubble?.contains(el)) return;
      const r = el.getBoundingClientRect();
      if (r.width < 2 || r.bottom < 0 || r.top > H || r.right < 0 || r.left > W) return;
      out.push(r);
    });
    out.push(...textRects(W, H));
    const top = this.topLimit();
    out.push({ left: 0, right: W, top: -999, bottom: top - 6 });
    out.push({ left: 0, right: W, top: this.dockTop() - 8, bottom: H + 999 });
    return out;
  }

  private hits(x: number, y: number, S: number, rs: Rect[], pad: number) {
    return rs.some((r) => x + S - 4 > r.left - pad && x + 4 < r.right + pad && y + S - 4 > r.top - pad && y + 4 < r.bottom + pad);
  }

  hitsC(x: number, y: number, sc: number, rs: Rect[], pad: number) {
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

  /** Busy moments keep him with your tab. */
  private sticky() {
    return !!this.retire || this.merge?.kind === "stage" || this.host.thinking() || this.barFocused();
  }

  /** Where your tab sits in the nest; and, when he docks, the pair's spot. */
  private home() {
    const n = document.querySelector("[data-companion-nest]");
    const S = this.S;
    if (!n) {
      this.nestAt = null;
      return { x: innerWidth / 2, y: innerHeight - 60, nx: innerWidth / 2, ny: innerHeight - 60, hs: 1, fill: 1, alone: false };
    }
    const r = n.getBoundingClientRect();
    this.nestAt = [r.left, r.top];
    const hs = (0.52 * r.width) / S;
    const ncx = r.left + r.width / 2;
    const ncy = r.top + r.height / 2;
    const fill = (0.8 * r.width) / S;
    const coming =
      this.merge?.kind === "home" && (this.merged || this.cx == null || Math.hypot(this.cx + S / 2 - ncx, this.cy + S / 2 - ncy) < 170);
    if (!coming) {
      // Alone: it fills the box and stays put there (it breathes in size only, see draw()).
      return { x: ncx - S / 2, y: ncy - S / 2, nx: ncx, ny: ncy, hs, fill, alone: true };
    }
    const d = ((S * 2 * PAIR_D) / 52) * hs;
    const ox = d * cl(1.5 * Math.cos(this.th), -1, 1);
    const oy = d * cl(1.5 * Math.sin(this.th), -1, 1);
    return { x: ncx - ox / 2 - S / 2, y: ncy - oy / 2 - S / 2, nx: ncx, ny: ncy, hs, fill, alone: false };
  }

  /**
   * Your tab, once it has settled in its box, is pinned there: it follows
   * the box exactly (scrolling, a phone's toolbar sliding away), with no
   * spring lag or wobble. It only moves again for an animation: when it's
   * sent somewhere else (meeting him, the All done stage), when docking
   * changes its spot in the box, or while he's being dragged.
   */
  private pinHome(H: { x: number; y: number; nx: number; ny: number }, yg: [number, number]) {
    const rx = H.x - H.nx;
    const ry = H.y - H.ny;
    const home = yg[0] === H.x && yg[1] === H.y && !this.drag;
    const same = this.pinAt != null && Math.abs(this.pinAt[0] - rx) < 0.5 && Math.abs(this.pinAt[1] - ry) < 0.5;
    if (home && ((this.pinned && same) || Math.hypot(this.yx - H.x, this.yy - H.y) < 1.5)) {
      this.pinned = true;
      this.pinAt = [rx, ry];
      this.yx = H.x;
      this.yy = H.y;
      this.yvx = this.yvy = 0;
    } else {
      this.pinned = false;
      this.pinAt = null;
    }
  }

  /**
   * He never sinks deeper into your tab than he sits when they're joined.
   * Where they overlap, both are cut away, so the further in he went the
   * more of him vanished into the cut-out, until he was all hole (flying
   * home into the box, dozing beside it). Pushed back to the joined
   * distance, he always shows as much of himself as the mark does.
   * Returns his corrected x; y and speeds are corrected in place.
   */
  private keepOut(cx: number): number {
    const S = this.S;
    const d = ((S * 2 * PAIR_D) / 52) * ((this.cs + this.ys) / 2);
    const dx = cx - this.yx;
    const dy = this.cy - this.yy;
    const reach = (S * (this.cs + this.ys)) / 2;
    if (Math.abs(dx) >= reach || Math.abs(dy) >= reach) return cx;
    if (!this.merge) {
      // On his own (passing by, dozing): out to a corner, overlapping only as much as the mark does.
      if (Math.abs(dx) >= d && Math.abs(dy) >= d) return cx;
      // Near the middle he goes up and to the right, the mark's own corner (clear of the bar below).
      const sx = Math.abs(dx) > d * 0.3 ? Math.sign(dx) : 1;
      const sy = Math.abs(dy) > d * 0.3 ? Math.sign(dy) : -1;
      if (this.cvx * sx < 0) this.cvx = 0;
      if (this.cvy * sy < 0) this.cvy = 0;
      if (Math.abs(dy) < d) this.cy = this.yy + sy * d;
      return Math.abs(dx) < d ? this.yx + sx * d : cx;
    }
    // Coming to join: they may meet side by side too (any pairing), so only the deeper side is held back.
    if (Math.max(Math.abs(dx), Math.abs(dy)) >= d) return cx;
    if (Math.abs(dx) >= Math.abs(dy) && Math.abs(dx) > 0.01) {
      const sx = Math.sign(dx);
      if (this.cvx * sx < 0) this.cvx = 0;
      return this.yx + sx * d;
    }
    const sy = Math.abs(dy) > 0.01 ? Math.sign(dy) : -1;
    if (this.cvy * sy < 0) this.cvy = 0;
    this.cy = this.yy + sy * d;
    return cx;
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
    const TP = why === "task" ? this.taskPt() : null;
    // A tip about a spot: right beside the spot, as planned (he may cover page text, never the spot).
    const P = why === "task" ? this.plan() : null;
    if (P) {
      [this.gx, this.gy] = this.planGoal(P);
      this.why = why;
      this.orbit = null;
      this.fly(why);
      return;
    }
    const news = this.host.pending() > 0 || this.bub?.kind === "tip";
    const S = this.S;
    const rs = this.shields();
    const W = innerWidth;
    const H = innerHeight;
    const top = this.topLimit();
    const F = this.focusPt();
    const pers = this.host.personality();
    const pointerFresh = this.px != null && now() - this.pt < 4;
    const explore = why === "idle" && Math.random() < 0.25;
    const curious = why !== "task" && pointerFresh && Math.random() < (pers === "curious" ? 0.45 : 0.25);
    let best: { x: number; y: number } | null = null;
    let bs = -1e9;
    const size = Math.max(1, this.mood, this.pet.roomy ? 1.9 : 1);
    for (let y = top + 8; y < H - S - 8; y += 16) {
      const row: [number, number, boolean][] = [];
      for (let x = 10; x < W - S - 10; x += 16) row.push([x, y, false]);
      // Peeking in from the screen edges.
      row.push([-S * 0.38, y, true], [W - S * 0.62, y, true]);
      for (const [x, yy, edge] of row) {
        // With something to tell you, he doesn't hide at the edges.
        if (edge && news) continue;
        if (this.hitsC(x, yy, size, rs, edge ? 4 : TP ? 16 : 10)) continue;
        const cx = x + S / 2;
        const cy = yy + S / 2;
        let sc = Math.random() * 60 - (edge ? (W < 700 ? 10 : 120) : 0);
        if (TP) {
          // Beside the spot a tip is about: about 30 px from it, near its top.
          const r = TP.r;
          const dx = Math.max(r.left - cx, 0, cx - r.right);
          const dy = Math.max(r.top - cy, 0, cy - r.bottom);
          sc = Math.random() * 6 - Math.abs(Math.hypot(dx, dy) - 30) * 1.6 - Math.abs(cy - (r.top + 24)) * 0.12;
        } else if (why === "near") sc = Math.random() * 8 - Math.hypot(x - (this.cx ?? x), yy - this.cy);
        else if (curious && this.px != null) sc -= Math.abs(Math.hypot(cx - this.px, cy - this.py) - 100) * 0.8;
        else {
          if (F && !explore) sc -= Math.abs(Math.hypot(cx - F.x, cy - F.y) - (W < 700 ? 80 : 160)) * 0.8;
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
    const fast = why === "blocked" || why === "task";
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
      if (this.drag && !this.drag.moved && Math.hypot(e.clientX - this.drag.sx, e.clientY - this.drag.sy) > 4) {
        this.drag.moved = true;
        noteFeeling("drag");
      }
      if (this.doze) {
        this.doze = false;
        this.go(Math.random() < 0.45 ? "yawn" : "bounce");
      }
      this.last = t0;
      // Petting: slow strokes over him with the mouse.
      if (e.pointerType === "mouse" && !e.buttons && !this.drag && e.target === hit) this.pet.strokeBy(Math.hypot(this.pvx, this.pvy));
    };
    const onDown = (e: PointerEvent) => {
      if (this.cx == null) return;
      e.preventDefault();
      this.px = e.clientX;
      this.py = e.clientY;
      this.pt = now();
      this.drag = { ox: e.clientX - this.cx, oy: e.clientY - this.cy, sx: e.clientX, sy: e.clientY, moved: false, at: now() };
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
      // Pressing and holding him without moving (touch screens): a pet, like slow strokes with a mouse.
      if (!dr.moved && now() - dr.at > 0.6 && this.cx != null) {
        this.dragged = now();
        if (this.pet.free()) {
          this.go("adore");
          this.pet.txt = { s: "purr", t0: now(), d: 1.2 };
        }
        noteFeeling("pet");
        return;
      }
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
      // A hard fling leaves him dizzy; otherwise he often shakes it off.
      if (Math.hypot(this.pvx, this.pvy) > 900) this.later(0.3, () => this.go("dizzy"));
      else if (Math.random() < 0.6)
        this.later(0.25, () => {
          if (this.st === "rest") this.go("shake");
        });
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
      if (this.cx != null && (this.cx < 0 || this.cx > innerWidth - this.S)) {
        this.edgeOut = now();
        this.choose("near");
      }
      // Waiting for room: tapping him shows it anyway.
      if (this.pet.wait) {
        this.pet.force = true;
        return;
      }
      // A tip open: tapping him puts it away. One waiting: it opens again.
      if (this.bub?.kind === "tip" && this.bub.ready) {
        const kind = this.bub.kind;
        this.hideBubble();
        this.host.bubbleDone(kind);
        return;
      }
      if (this.host.poke()) return;
      // How he answers a poke depends on how he feels; what he offers above (poke) never does.
      const fe = feelingsNow();
      const pick = (a: string[]) => a[Math.floor(Math.random() * a.length)];
      if (fe.grumpy >= 0.45) {
        this.go("shake");
        this.host.say(pick(["Hmph.", "Still a little grumpy.", "…fine. Hi.", "A pet might help."]));
      } else if (fe.hurt >= 0.45) {
        this.go("nod");
        this.host.say(pick(["Hi…", "I'm okay.", "Still here."]));
      } else {
        this.go(Math.random() < 0.5 ? "bounce" : "joy");
        this.host.say(pick(fe.fond >= 0.5 ? ["Hi, you!", "Hehe. Hi!", "Always here for you."] : ["Nothing needs fixing here.", "All good here. Ask me anything below.", "Hi! Nothing to fix right now.", "Need anything? Just ask below."]));
      }
    };
    const onScroll = (() => {
      let lastY = pageScrollY();
      return () => {
        const y = pageScrollY();
        const dy = y - lastY;
        lastY = y;
        if (this.cx == null) return;
        this.last = now();
        this.check = Math.min(this.check, 0.15);
        // Holding still for a tip: no bob from scrolling (stepAside handles a real collision).
        if (!this.merged && !this.drag && !this.path && !this.holdStill()) this.cvy -= cl(dy * 5, -260, 260);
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
    const offScroll = onPageScroll(onScroll);
    document.addEventListener("visibilitychange", onVisible);
    this.off.push(
      () => document.removeEventListener("pointermove", onMove),
      () => hit.removeEventListener("pointerdown", onDown),
      () => document.removeEventListener("pointerup", onUp),
      () => hit.removeEventListener("click", onClick),
      offScroll,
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
      if (this.cx != null) this.pet.tick(t, dt);
      this.face(t, dt);
      this.stepBox();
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
    this.S = innerWidth < 700 ? 44 : 36;
    const S = this.S;
    const H = this.home();

    if (this.cx == null && this.enter) {
      // Out of the bar: he starts docked with your tab and hops.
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

    // Only a violent cursor whip straight through him counts as a nudge; normal/brisk movement leaves him clickable.
    if (
      !this.drag &&
      !(this.merged && this.merge?.kind === "home") &&
      now() - this.dragged > 0.8 &&
      this.px != null &&
      t - this.pt < 0.12 &&
      Math.hypot(this.pvx, this.pvy) > 1450 &&
      Math.hypot(this.px - (cx + S / 2), this.py - (this.cy + S / 2)) < S * 0.6 &&
      t - this.nudged > 0.9
    ) {
      this.nudged = t;
      noteFeeling("nudge");
      // Nudged once too often: a "hmph" over him, and only at high grumpiness does he snap.
      const fe = feelingsNow();
      if (fe.grumpy >= 0.4) {
        setCompanionExpression("angry", 10);
        this.pet.txt = { s: "hmph", t0: t + 0.2, d: 1.3 };
      }
      if (fe.grumpy >= 0.8 && !this.bub) this.host.say("Hey! Enough nudging.", 1800);
      this.path = null;
      this.cvx += cl(this.pvx * 0.65, -600, 600);
      this.cvy += cl(this.pvy * 0.65, -600, 600);
      this.orbit = null;
      if (this.merge && !this.sticky()) this.merge = null;
      this.merged = false;
      // Knocked aside, he springs back to his spot rather than fleeing from you.
      this.go("bounce");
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
      } else if (this.holdStill()) {
        // A tip is open: no drifting, so it can be read.
        ck = [8, 5.6, 200];
      } else {
        // Hovering: a gentle drift around his spot.
        const ph = this.ph;
        // Playful, he drifts wider; hurt, he barely moves.
        const da = 1 + 0.8 * this.fe.playful - 0.5 * this.fe.hurt;
        cg = [this.gx + da * (6 * Math.sin(t * 0.83 + ph) + 3 * Math.sin(t * 2.1 + ph * 2)), this.gy + da * (5 * Math.sin(t * 1.27 + ph) + 2 * Math.cos(t * 2.7))];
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
        // Your tab comes to him.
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
      // Circling your tab, as he pleases.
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
    this.pinHome(H, yg);
    if (this.drag && this.px != null) {
      const nx = this.px - this.drag.ox;
      const ny = this.py - this.drag.oy;
      this.cvx = lerp(this.cvx, (nx - cx) / Math.max(dt, 0.001), 0.4);
      this.cvy = lerp(this.cvy, (ny - this.cy) / Math.max(dt, 0.001), 0.4);
      cx = nx;
      this.cy = ny;
    } else if (cg) [cx, this.cy, this.cvx, this.cvy] = spring(cx, this.cy, this.cvx, this.cvy, cg[0], cg[1], ...ck, dt);
    if (!this.drag) cx = this.keepOut(cx);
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
        // Docked in the box, he sits exactly on your tab, so the pair stays still while you scroll.
        const a = this.pinned && this.merge.kind === "home" ? 1 : Math.min(1, dt * 14);
        cx = this.cx = cx + (this.yx + ox - cx) * a;
        this.cy += (this.yy + oy - this.cy) * a;
        this.cvx += (this.yvx - this.cvx) * a;
        this.cvy += (this.yvy - this.cvy) * a;
      }
      // Your tab left to listen somewhere else: a docked pair lets go, so he isn't left sitting in an empty box.
      if (this.merge.kind === "home" && !this.retire && youAway()) this.merge.until = Math.min(this.merge.until, now());
      if (this.merged && this.merge.kind === "stage" && now() > this.merge.until) {
        // The finale is over: the pair flies back down into the bar together,
        // stays docked a moment, then he goes about his day.
        this.merge = { kind: "home", state: "rest", until: now() + 2.5, hold: 2.5 };
        this.stageSc = null;
        if (this.st !== "joy") this.go("rest");
      } else if (this.merged && now() > this.merge.until && (this.st === "rest" || this.st === "listen") && !this.sticky()) {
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
      const P = this.plan();
      if (P) {
        // Beside a spot: he keeps to his planned place as the page moves (a scroll, a card opening).
        const [px, py] = this.planGoal(P);
        if (Math.hypot(px - this.gx, py - this.gy) > 1) {
          this.gx = px;
          this.gy = py;
          if (this.path) {
            // Mid-flight: the flight lands on the new place.
            this.path.x1 = px;
            this.path.y1 = py;
          } else if (Math.hypot(px - cx, py - this.cy) > 80) this.fly("task");
        }
      } else if (this.check <= 0 && this.holdStill()) {
        this.check = 0.2;
        if (!this.path) this.stepAside();
      } else if (this.check <= 0) {
        // Something moved under him (a scroll, a new card): he finds another spot.
        this.check = 0.35;
        const rs = this.shields();
        const resting = Math.hypot(this.cvx, this.cvy) < 60;
        if (
          (!this.path && resting && this.hitsC(cx, this.cy, this.cs, rs, -2)) ||
          (this.hitsC(this.gx, this.gy, Math.max(this.cs, this.mood), rs, this.why === "dropped" ? -2 : 5) && this.gx > 0 && this.gx < innerWidth - S)
        ) {
          this.choose(this.taskPt() ? "task" : "blocked");
          this.next = t + 5;
        }
      }
      const hoveringHim =
        this.px != null &&
        t - this.pt < 1.2 &&
        Math.hypot(this.px - (cx + S / 2), this.py - (this.cy + S / 2)) < S * 1.15;
      if (t > this.next && !this.doze && !this.taskPt() && !this.holdStill() && !hoveringHim) {
        const [home, orbit, wait] = WHIMS[this.host.personality()];
        const r = Math.random();
        // Your tab is away listening (visit.ts): no docking with an empty box.
        if (r < home && !youAway()) {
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
    const lk = this.pet.look;
    if (lk && lk.until > t && !this.drag) {
      const el = document.querySelector(lk.sel);
      if (el) {
        const r = el.getBoundingClientRect();
        const dx = r.left + r.width / 2 - (cx + S / 2);
        const dy = r.top + r.height * 0.4 - (this.cy + S / 2);
        const q = Math.hypot(dx, dy) || 1;
        this.tx = dx / q;
        this.ty = dy / q;
        this.lookT = t + 0.5;
      }
    }
    if (this.pet.wait && !this.drag) {
      const ph = Math.floor((t - this.pet.waitAt) / 1.3) % 3;
      this.tx = [-0.85, 0.85, 0][ph];
      this.ty = [-0.45, -0.45, -0.95][ph];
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
    if (this.holdStill()) {
      this.mood = 1;
      this.moodNext = Math.max(this.moodNext, t + 3);
    }
    if (t > this.moodNext && !this.doze) {
      this.moodNext = t + 5 + Math.random() * 8;
      const pick = [1, 1, 1, 0.8, 0.9, 1.2, 1.35, 1.5][Math.floor(Math.random() * 8)];
      this.mood = pick > 1 && this.hitsC(cx, this.cy, pick, this.shields(), 4) ? 1 : pick;
    }
    let cT = this.mood;
    // He's right by your tab's box (passing, dozing near it): it shrinks to make room for him.
    const near = H.alone && Math.hypot(cx + S / 2 - H.nx, this.cy + S / 2 - H.ny) < S * 1.25;
    let yT = H.alone && !near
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
      if (this.st === "bounce" || this.st === "joy" || this.st === "barrelroll") cT = 1.3;
      if (this.orbit) cT = 0.9 + 0.25 * (0.5 + 0.5 * Math.sin(t * 0.9));
    }
    if (!this.merge) {
      // Sad, he's a touch smaller; as a shape, about his usual size.
      const g = moodNow();
      if (g < 0) cT *= 1 + 0.1 * g;
      if (this.pet.sm > 0.05) cT = Math.min(cT, 1.12);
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
    const edge = cx < 0 || cx > innerWidth - S;
    hit.toggleAttribute("data-edge", edge);
    // Docked with your tab, a tap goes to your tab: it's the microphone.
    hit.style.pointerEvents = this.merged && this.merge?.kind === "home" ? "none" : "";
    // Peeking from an edge with news: he comes out.
    if (edge && (this.host.pending() > 0 || this.bub?.kind === "tip") && !this.path && !this.drag && !this.merged && now() - this.edgeOut > 1.2) {
      this.edgeOut = now();
      this.choose("near");
    }
    this.placeBubble(dt);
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
    let rollScaleX = 1;
    let barrelArc = 0;
    // A gentle bob, except with your tab or while he holds the resting angle around a stretch (he holds still then).
    if (!L.drag) by = Math.sin(t * (L.doze ? 0.9 : 2.2)) * (L.doze ? 0.8 : 1.5) * (1 - L.join) * (1 - L.restK);
    // Puzzled by the spot a tip is about: his eyes go wide and he swings like a bell, then he's off to the bar.
    const pz = L.tipBox?.phase === "puzzle" && L.tipBox.at !== Infinity ? (now() - L.tipBox.at) / PUZZLE_S : -1;
    const puzzled = pz >= 0 && pz <= 1;
    const done = () => {
      L.st = "rest";
    };
    if (L.merged) {
      const [ox, oy] = L.offset(L.th);
      const q = Math.hypot(ox, oy) || 1;
      if (L.st === "listen") {
        bx += (-ox / q) * 2.2 * k;
        by += (-oy / q) * 2.2 * k;
        // Steady: the waves in your tab show the listening.
        idea = 0.6;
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
      } else if (L.st === "confused") {
        spin = -8 * Math.sin(Math.PI * cl(e / 1.8));
        if (e > 2.1) done();
      } else if (L.st === "curious") {
        by -= 3 * k * Math.sin(Math.PI * cl(e / 1.8));
        spin = 7 * Math.sin(Math.PI * cl(e / 1.8));
        if (e > 2.1) done();
      } else if (L.st === "happy") {
        by -= 6 * k * Math.max(0, Math.sin(Math.PI * cl(e / 0.5)));
        happy = e < 1.5;
        if (e > 1.8) done();
      } else if (L.st === "angry") {
        bx += Math.sin(e * 28) * 1.6 * cl(1 - e / 1.2);
        if (e > 1.5) done();
      } else if (L.st === "barrelroll") {
        const q = cl(e / 1.15);
        const ease = q < 0.5 ? 2 * q * q : 1 - Math.pow(-2 * q + 2, 2) / 2;
        bx += 12 * Math.sin(2 * Math.PI * q);
        by -= 14 * Math.sin(Math.PI * q);
        spin = 360 * ease;
        const cs = Math.cos(2 * Math.PI * ease);
        rollScaleX = (cs >= 0 ? 1 : -1) * Math.max(0.16, Math.abs(cs));
        barrelArc = Math.sin(Math.PI * q);
        happy = q >= 0.7;
        if (e > 1.2) done();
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
      } else if (L.st === "confused") {
        const q = cl(e / 0.25) * (e < 1.8 ? 1 : cl(1 - (e - 1.8) / 0.3));
        spin = (-11 + 5 * Math.sin(e * 5)) * q;
        if (e > 2.1) done();
      } else if (L.st === "curious") {
        const q = cl(e / 0.22) * (e < 1.8 ? 1 : cl(1 - (e - 1.8) / 0.3));
        by -= 4 * q;
        spin = 9 * q;
        if (e > 2.1) done();
      } else if (L.st === "happy") {
        by -= 8 * Math.max(0, Math.sin(Math.PI * cl(e / 0.5)));
        happy = e < 1.2;
        if (e > 1.4) done();
      } else if (L.st === "angry") {
        bx += Math.sin(e * 28) * 2 * cl(1 - e / 1.2);
        if (e > 1.5) done();
      } else if (L.st === "barrelroll") {
        const q = cl(e / 1.15);
        const ease = q < 0.5 ? 2 * q * q : 1 - Math.pow(-2 * q + 2, 2) / 2;
        bx += 36 * Math.sin(2 * Math.PI * q);
        by -= 24 * Math.sin(Math.PI * q);
        spin = 360 * ease;
        const cs = Math.cos(2 * Math.PI * ease);
        rollScaleX = (cs >= 0 ? 1 : -1) * Math.max(0.16, Math.abs(cs));
        barrelArc = Math.sin(Math.PI * q);
        happy = q >= 0.72;
        if (e > 1.2) done();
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
      } else if (L.st === "tap") {
        // He reaches over to the button, presses into it, and comes back.
        const el = L.tapSel ? findSpot(L.tapSel) : null;
        const r = el?.getBoundingClientRect();
        if (r && r.width > 0) {
          const v = tapVector(cx0 + S / 2, L.cy + S / 2, (S * L.cs) / 2, r);
          // Where his head meets the button: the press ripple shows there.
          const hit = tapPoint(cx0 + S / 2, L.cy + S / 2, r);
          noteTapContact(hit.x, hit.y);
          const reach = tapReach(e);
          bx += v.dx * reach;
          by += v.dy * reach;
          sy *= tapSquash(e);
        }
        perk = 1;
        if (e > TAP_S) {
          L.tapSel = null;
          done();
        }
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
    // Quirks and waiting for room: his own little poses.
    const P = L.pet;
    let qp: Pose | null = null;
    if (P.wait && !L.merged && !L.drag) qp = waitPose(t - P.waitAt);
    else if (QUIRK[L.st] && !L.merged) {
      qp = quirkPose(L.st, e, P.dir);
      if (qp.ended) done();
    }
    if (qp) {
      bx += qp.bx;
      by += qp.by;
      sy *= qp.sy;
      spin += qp.spin;
    }
    const g = moodNow();
    if (g < 0 && !L.merged) by += -g * 3;
    if (now() - L.feAt > 1) {
      L.feAt = now();
      L.fe = feelingsNow();
    }
    const fe = L.fe;
    // Hurt, he sags a little; proud, he floats a touch higher and taller.
    if (!L.merged) {
      by += fe.hurt * 2.5 - fe.proud * 2;
      sy *= 1 + 0.04 * fe.proud - 0.04 * fe.hurt;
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
    const stretch = cl(spd / 1100, 0, 0.1) * (1 - L.join);
    const mx = cx + cw / 2;
    const my = cy + ch / 2;
    // In the flat: only a slight lean into the motion (the turn itself is 3D-ish, see glass below).
    if (puzzled) spin += bell(pz) * (reduceMotion() ? 0 : 1);
    const tilt = spin + (cl(L.cvx * 0.015, -4, 4) + (L.drag ? Math.sin(t * 9) * 5 : 0)) * (1 - L.join) * (1 - L.restK);
    // 3D-ish: he turns a little with his motion and sways when idle, around the one resting angle,
    // and settles at that angle while he's with your tab. Playful, he sways a bit more; dozing, hardly.
    const sway = (L.doze ? 0.3 : 1 + 0.4 * fe.playful) * (L.drag ? 0 : 1);
    const turn = mixTilt(flightTilt(L.cvx, L.cvy, t + L.ph, sway, reduceMotion()), REST, Math.max(L.join, L.restK));
    const rot = `translate(${f(mx)} ${f(my)}) rotate(${f(tilt)}) scale(${rollScaleX.toFixed(3)} 1) rotate(${f(va)}) scale(${(1 + stretch).toFixed(3)} ${(1 - stretch * 0.55).toFixed(3)}) rotate(${f(-va)}) translate(${f(-mx)} ${f(-my)})`;
    const YR = `x="${f(YX)}" y="${f(YY)}" width="${f(Sy)}" height="${f(Sy)}" rx="${f(Ry)}"`;
    // Settled alone in its box, your tab is drawn in the box itself (see nestSvg).
    // Away listening somewhere else (visit.ts draws it there): not drawn here at all.
    // Stretched into the bar (VoiceBar useYouStretch), your tab IS the bar: no small tab is drawn
    // until it has shrunk home, so there's never a little tab and a big box at once.
    const away = youAway() || !!document.querySelector(".cc-bar:is([data-you-box], [data-you-shrink]):not([data-you-still])");
    const nest = L.pinned && !L.merged && !over && L.nestAt && !away ? L.nestAt : null;
    // Listening (the bar's mic is on): your tab glows softly and shows sound waves inside.
    // Your tab is the microphone, so nothing is drawn on it otherwise.
    // It fades in and out over a quarter second (the glow, the ring, the waves) rather than switching in a frame.
    const hearNow = !away && document.documentElement.hasAttribute("data-cc-listening");
    const hearClock = performance.now();
    if (hearNow ? hearFade.v < 1 : hearFade.v > 0) {
      const hearStep = Math.min(1, (hearClock - hearFade.at) / (reduceMotion() ? 150 : 250));
      hearFade.v = hearNow ? Math.min(1, hearFade.v + hearStep) : Math.max(0, hearFade.v - hearStep);
    }
    hearFade.at = hearClock;
    const hear = hearFade.v;
    const hearing = hear > 0.01;
    const level = hearNow ? Number(document.querySelector<HTMLElement>(".cc-voice-mark")?.style.getPropertyValue("--cc-level")) || 0 : 0;
    const glowDef = (gid: string) => `<filter id="${gid}" x="-1" y="-1" width="3" height="3"><feGaussianBlur stdDeviation="${f(Sy * 0.14)}"/></filter>`;
    const glowRect = (x: number, y: number, gid: string) =>
      `<rect x="${f(x)}" y="${f(y)}" width="${f(Sy)}" height="${f(Sy)}" rx="${f(Ry)}" fill="var(--you)" opacity="${o(0.6 * hear)}" filter="url(#${gid})"/>`;
    const yBox = { x: YX, y: YY, w: Sy, h: Sy };
    // The "tap to talk" glow around your tab (globals.css .cc-voice-mark[data-you-at]) follows your tab's
    // drawn size and spot every frame, so it shrinks with it when he docks on it (Ryan, Dec 11).
    if (!away) followHint(YX, YY, Sy, Ry);
    const ysq = nest || away ? "" : (hearing ? glowRect(YX, YY, "lvG") : "") + glassChip("lv", "Y", (fill, extra = "") => `<rect ${YR} fill="${fill}"${extra}/>`, yBox, REST, 0.6);
    if (nest) {
      const nx = YX - nest[0];
      const ny = YY - nest[1];
      const NR = `x="${f(nx)}" y="${f(ny)}" width="${f(Sy)}" height="${f(Sy)}" rx="${f(Ry)}"`;
      // Alone in its box while it listens: the glow, a thin ring in your color, and the waves.
      const listen = hearing
        ? `<rect x="${f(nx - 3)}" y="${f(ny - 3)}" width="${f(Sy + 6)}" height="${f(Sy + 6)}" rx="${f(Ry + 3)}" fill="none" stroke="var(--you)" stroke-width="2" opacity="${o(0.85 * hear)}"/>` +
          `<g opacity="${o(hear)}">${wavesGlyph(nx + Sy / 2, ny + Sy / 2, Sy * 0.42, t, level)}</g>`
        : "";
      L.inNest(
        `<defs>${markDefs("lvn")}${hearing ? glowDef("lvnG") : ""}</defs>${hearing ? glowRect(nx, ny, "lvnG") : ""}${glassChip("lvn", "Y", (fill, extra = "") => `<rect ${NR} fill="${fill}"${extra}/>`, { x: nx, y: ny, w: Sy, h: Sy }, REST, 0)}${listen}`,
      );
    } else L.inNest("");
    if (L.inBox()) {
      // He IS the box right now (it carries his eyes): only your tab is drawn here, if it's out.
      L.host.overlay.innerHTML = ysq ? `<defs>${markDefs("lv")}${hearing ? glowDef("lvG") : ""}</defs>${ysq}` : "";
      L.moodColors();
      return;
    }
    // A geometric shape: his whole body morphs (the rounded square becomes a path).
    const lib = P.shapes;
    const geo = lib && !L.merged && P.sm > 0.01 ? lib.geoOf(P.shape) : null;
    const gm = geo && lib ? Math.min(1.08, lib.backOut(P.sm)) : 0;
    const cBox = { x: cx, y: cy, w: cw, h: ch };
    // His slab in perspective (glass.ts glassSlab): his flat outline, leaned and squashed the way he flies, then turned.
    const lean = new DOMMatrix()
      .translate(mx, my)
      .rotate(tilt)
      .scale(rollScaleX, 1)
      .rotate(va)
      .scale(1 + stretch, 1 - stretch * 0.55)
      .rotate(-va)
      .translate(-mx, -my);
    const outline = mapPts(geo && lib ? pathPts(lib.geoD(geo, gm, cx + cw / 2, cy + ch / 2, cw / 2, ch / 2)) : roundRectPts(cx, cy, cw, ch, R), lean);
    const slab = glassSlab("lv", "C", outline, cBox, turn, 0.75);
    const csq = slab.svg;
    const squash = frontMatrix(cBox, turn);
    let s: string;
    if (over) {
      // He's always in front of your tab: no cut-out, his edge and rim keep the two apart.
      s = `<defs>${markDefs("lv")}${hearing ? glowDef("lvG") : ""}</defs>${ysq}${csq}`;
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
    } else s = `<defs>${markDefs("lv")}${hearing ? glowDef("lvG") : ""}</defs>${ysq}${csq}`;
    // The waves on your tab when it's out here (joined with him, or on its way): on the part he doesn't cover.
    if (hearing && !nest && !away) {
      const ycx = YX + Sy / 2;
      const ycy = YY + Sy / 2;
      let wx = ycx;
      let wy = ycy;
      let ws = Sy * 0.42;
      if (over) {
        const dx = ycx - (cx + cw / 2);
        const dy = ycy - (cy + ch / 2);
        const d = Math.hypot(dx, dy) || 1;
        wx += (dx / d) * Sy * 0.2;
        wy += (dy / d) * Sy * 0.2;
        ws = Sy * 0.3;
      }
      s += `<g opacity="${o(hear)}">${wavesGlyph(wx, wy, ws, t, level)}</g>`;
    }

    // Glow, dim and shapes.
    {
      const sh =
        lib && P.shape && !L.merged
          ? lib.shapeSvg(P.shape, lib.backOut(P.sm), t, { body: "url(#lvC)", sheen: "url(#lvH)", comp: "var(--comp)", you: "var(--you)", ink: "var(--ink)", ground: "var(--ground)" })
          : null;
      const tf = `${rot} translate(${f(cx)} ${f(cy)}) scale(${(cw / 52).toFixed(4)} ${(ch / 52).toFixed(4)})`;
      let pre = "";
      if (g > 0.03 && !L.merged) {
        const r = Sc * (1 + 0.4 * Math.min(1, g) + 0.06 * Math.sin(t * 3));
        pre += `<defs><radialGradient id="lvGlow"><stop offset=".3" style="stop-color:var(--comp)" stop-opacity="${f(0.55 * Math.min(1, g))}"/><stop offset="1" style="stop-color:var(--comp)" stop-opacity="0"/></radialGradient></defs><circle cx="${f(cx + cw / 2)}" cy="${f(cy + ch / 2)}" r="${f(r)}" fill="url(#lvGlow)"/>`;
      }
      if (sh?.back) pre += `<g transform="${tf}">${sh.back}</g>`;
      s = pre + s;
      const ovl =
        g > 0.03 ? slab.front("#fff", ` opacity="${f(0.16 * Math.min(1, g))}"`) : g < -0.03 ? slab.front("var(--ground)", ` opacity="${(0.5 * Math.min(1, -g)).toFixed(2)}"`) : "";
      if (ovl) s += ovl;
      if (sh?.front) s += `<g transform="${tf}">${sh.front}</g>`;
    }

    // His eyes sit on the side away from your tab, and never look into the cut-out.
    const near = Math.hypot(cx0 - L.yx, L.cy - L.yy) < S * 1.9 * Math.max(L.cs, L.ys);
    const sx = near ? (cx0 >= L.yx ? 1 : -1) : 1;
    const syy = near ? (L.cy <= L.yy ? -1 : 1) : -1;
    let gx = L.gazeX;
    let gy = L.gazeY;
    const gl = Math.hypot(gx, gy);
    if (gl > 1) {
      gx /= gl;
      gy /= gl;
    }
    L.eo += ((over ? 1 : 0) - L.eo) * Math.min(1, L.dt * 7);
    const eo = L.eo;
    gx = lerp(gx, sx > 0 ? Math.max(gx, -0.15) : Math.min(gx, 0.15), eo);
    gy = lerp(gy, syy < 0 ? Math.min(gy, 0.15) : Math.max(gy, -0.15), eo);
    const bxE = lerp(0.5, 0.5 + 0.12 * sx, eo);
    const byE = lerp(0.47, 0.5 + 0.12 * syy, eo);
    const open = (L.blink > 0 && !L.doze ? 0.12 : 1) * (L.closeT ? Math.max(0.04, 1 - (t - L.closeT) / 0.32) : 1);
    const ex0 = cx + cw * bxE + gx * Sc * 0.17;
    const ey0 = cy + ch * byE + gy * Sc * 0.17;
    // In a geometric body his eyes stay inside it.
    const [ex, ey, esp] = geo && lib ? lib.geoEyes(geo, Math.min(1, gm), cx + cw / 2, cy + ch / 2, cw / 2, ch / 2, ex0, ey0, Sc * 0.14, Sc) : [ex0, ey0, Sc * 0.14];
    const eyeColor = L.host.eyeColor();
    // Which eyes fit (eyes.ts): a quirk's own eyes first, then his mood. Brows only for a real change of mood.
    const look = lookFor({
      state: L.st,
      expression: expressionNow(),
      feelings: fe,
      mood: g,
      happy,
      wide: perk > 0 || puzzled || (L.st === "barrelroll" && !happy),
      surprised: alarm > 0,
      dozing: L.doze,
    });
    const closing = !!L.closeT;
    const ek = qp?.eyes ?? (closing ? "open" : look.eyes);
    s += `<g transform="${squash ? squash + " " : ""}${rot}">${ek === "spiral" ? spiralEyes(ex, ey, esp, Sc, eyeColor, t) : eyesSvg(ek, ex, ey, esp, Sc, eyeColor, open, t, companionHasLashes())}`;
    if (!L.doze && !closing && !qp?.eyes) s += browsSvg(look, ex, ey, esp, Sc, eyeColor);
    s += "</g>";
    if (puzzled) {
      // A little "!" in your tab's color pops up beside him while he jingles.
      const q = Math.min(1, pz / 0.2);
      const sc = 0.3 + 0.7 * (1 - Math.pow(1 - q, 3)) + 0.1 * Math.sin(Math.PI * q);
      const ox = cx + cw + Sc * 0.12;
      const oy = cy - Sc * 0.1;
      s += `<text x="${f(ox)}" y="${f(oy)}" transform="rotate(14 ${f(ox)} ${f(oy)}) translate(${f(ox)} ${f(oy)}) scale(${f(sc)}) translate(${f(-ox)} ${f(-oy)})" text-anchor="middle" font-family="var(--font-bricolage), sans-serif" font-weight="800" font-size="${f(Sc * 0.5)}" fill="var(--you)" opacity="${f(Math.min(1, q * 2) * (pz > 0.85 ? (1 - pz) / 0.15 : 1))}">!</text>`;
    }
    if (barrelArc > 0.05) {
      const r1 = Sc * (0.85 + 0.12 * barrelArc);
      const r2 = Sc * (1.12 + 0.16 * barrelArc);
      s +=
        `<circle cx="${f(mx)}" cy="${f(my)}" r="${f(r1)}" fill="none" stroke="var(--comp)" stroke-width="2.2" stroke-dasharray="18 14" stroke-dashoffset="${f(-e * 150)}" opacity="${f(barrelArc * 0.9)}"/>` +
        `<circle cx="${f(mx)}" cy="${f(my)}" r="${f(r2)}" fill="none" stroke="var(--you)" stroke-width="1.6" stroke-dasharray="12 18" stroke-dashoffset="${f(e * 120)}" opacity="${f(barrelArc * 0.7)}"/>`;
    }
    if (qp && qp.puff > 0) s += puffSvg(cx + cw / 2 + P.dir * cw * 0.42, cy + ch * 0.62, P.dir, qp.puff, Sc, "var(--ink)", qp.big);
    // Happy: a burst of little squares in both colors.
    const bt = t - burstAt();
    if (bt < 0.9 && !L.merged) {
      const p = bt / 0.9;
      for (let i = 0; i < 8; i++) {
        const a = (i / 8) * Math.PI * 2 + 0.39;
        const r = Sc * (0.6 + p * 1.25);
        const q = Sc * 0.17 * (1 - p * 0.6);
        s += `<rect x="${f(cx + cw / 2 + Math.cos(a) * r - q / 2)}" y="${f(cy + ch / 2 + Math.sin(a) * r - q / 2)}" width="${f(q)}" height="${f(q)}" rx="${f(q * 0.3)}" fill="${i % 2 ? "var(--you)" : "var(--comp)"}" opacity="${f(1 - p)}"/>`;
      }
    }
    // A little word over him: achoo, hic, purr, woof.
    const tx = P.txt;
    if (tx && t >= tx.t0 && t < tx.t0 + tx.d) {
      const p = (t - tx.t0) / tx.d;
      const big = tx.s === "ACHOO!";
      const dx = /ach/i.test(tx.s) ? P.dir * Sc * 0.75 : 0;
      s += `<text x="${f(cx + cw / 2 + dx)}" y="${f(cy - Sc * 0.22 - p * Sc * 0.5)}" text-anchor="middle" font-family="var(--font-geist-mono), monospace" font-weight="600" font-size="${f(Sc * (big ? 0.42 : 0.3))}" fill="var(--ink)" opacity="${f(1 - p * p)}">${tx.s}</text>`;
    }
    // Waiting for room: he holds a little note with typing dots.
    if (P.wait && !L.merged) {
      const side = cx0 + S / 2 < innerWidth / 2 ? 1 : -1;
      const nw = Sc * 0.78;
      const nh = Sc * 0.52;
      const nx = side > 0 ? cx + cw + Sc * 0.06 : cx - nw - Sc * 0.06;
      const ny = cy + ch * 0.12 + Math.sin(t * 2.4) * 1.5;
      s +=
        `<g transform="rotate(${f(Math.sin(t * 2.4) * 6)} ${f(nx + nw / 2)} ${f(ny + nh / 2)})"><rect x="${f(nx)}" y="${f(ny)}" width="${f(nw)}" height="${f(nh)}" rx="${f(Sc * 0.1)}" fill="var(--surface-color)" stroke="var(--ink)" stroke-opacity=".3" stroke-width="1"/>` +
        [0, 1, 2].map((i) => `<circle cx="${f(nx + nw * (0.27 + 0.23 * i))}" cy="${f(ny + nh / 2)}" r="${f(Sc * 0.045)}" fill="var(--ink)" opacity="${f(0.3 + 0.7 * Math.max(0, Math.sin(t * 6 - i * 0.9)))}"/>`).join("") +
        `</g>`;
    }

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
    const pend = L.host.pending();
    if (pend && !L.bub && !L.merged) {
      // What's waiting: a red count on him until it's dealt with.
      const bx2 = cx + cw - 2;
      const by2 = cy + 2;
      s +=
        `<circle cx="${f(bx2)}" cy="${f(by2)}" r="8" fill="#d6453d" stroke="var(--ground)" stroke-width="2"/>` +
        `<text x="${f(bx2)}" y="${f(by2 + 3.6)}" text-anchor="middle" font-family="var(--font-geist-mono), monospace" font-size="10" font-weight="600" fill="#fff">${Math.min(9, pend)}</text>`;
    }
    if (L.doze) {
      s += `<text x="${f(cx + cw + 2)}" y="${f(cy - 2 + Math.sin(t * 1.3) * 2)}" font-family="var(--font-geist-mono), monospace" font-size="${f(Sc * 0.32)}" fill="var(--ink)" opacity="${f(0.35 + 0.25 * Math.sin(t * 1.3))}">z</text>`;
    }
    L.host.overlay.innerHTML = s;
    L.moodColors();
  }

  /** With Free spirit on, his color (and yours, with Both of you) follows his mood. */
  private moodColors() {
    const t = now();
    if (t - this.base.at > 1) {
      const cs = getComputedStyle(document.documentElement);
      this.base = { you: cs.getPropertyValue("--you").trim(), comp: cs.getPropertyValue("--comp").trim(), at: t };
    }
    const mc = this.moodCols.step(this.base, readFreeSpirit(), { dozing: this.doze, adoring: this.st === "adore" }, this.dt);
    for (const st of [this.host.overlay.style, this.nestSvg?.style]) {
      if (!st) continue;
      if (mc) {
        st.setProperty("--comp", mc.comp);
        st.setProperty("--you", mc.you);
      } else if (st.getPropertyValue("--comp")) {
        st.removeProperty("--comp");
        st.removeProperty("--you");
      }
    }
  }

  /** Draws your tab inside its box, or (with "") clears it from there. */
  private inNest(svg: string) {
    let el = this.nestSvg;
    if (!svg) {
      if (el && el.innerHTML) el.innerHTML = "";
      return;
    }
    const n = document.querySelector("[data-companion-nest]");
    if (!n) return;
    if (!el) {
      el = this.nestSvg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
      el.setAttribute("aria-hidden", "true");
      el.setAttribute("class", "cc-lively-nest");
    }
    if (el.parentNode !== n) n.appendChild(el);
    el.innerHTML = svg;
  }
}
