/**
 * The helper pet inside Lively (prototype v29 to v36): little quirks
 * (yawns, sneezes, hiccups, a shake), the shapes he turns into when
 * something calls for it, and waiting for room when there's no space for
 * what he has to say.
 *
 * Rules:
 * - Anything he has to say interrupts a quirk or a shape at once.
 * - Mood and quirks change only his body language, never his help.
 * - Shapes are never random: a photo, a moment (a heart on approve), the
 *   words on screen or your own words call for them, and he takes the
 *   least-used fit for what's on screen, so he doesn't repeat himself.
 * - Only with room: he looks for a roomier spot first, for up to 10 s.
 *
 * The shapes library is a separate chunk, loaded the first time he needs it.
 */

import { clamp as cl, lerp, type EyeKind } from "./face";
import { feel, readFreeSpirit } from "./mood";
import { noteFeeling } from "./feelings";
import type { LivelyEngine, LivelyState } from "./lively";

type Shapes = typeof import("./shapes");

/** How long each quirk plays, in seconds. */
export const QUIRK: Partial<Record<LivelyState, number>> = { yawn: 2.4, sneeze: 1.75, bigsneeze: 3.6, hiccup: 3.2, shake: 0.8, dizzy: 1.6, adore: 1.6, poof: 0.6 };

export type PetEyes = EyeKind | "spiral";

/** A quirk's pose: offsets in px for a 36 px companion, eyes, mouth (0..1) and sneeze puff (0..1). */
export interface Pose {
  bx: number;
  by: number;
  sy: number;
  spin: number;
  eyes: PetEyes | null;
  mouth: number;
  puff: number;
  big: boolean;
  ended: boolean;
}

const now = () => performance.now() / 1000;
const sn = (x: number) => Math.sin(Math.PI * cl(x));

export function quirkPose(st: LivelyState, e: number, dir: number): Pose {
  const P: Pose = { bx: 0, by: 0, sy: 1, spin: 0, eyes: null, mouth: 0, puff: 0, big: false, ended: e > (QUIRK[st] ?? 0) };
  const d = dir;
  if (st === "yawn") {
    const a = sn(e / 1.9);
    P.sy = 1 + 0.14 * Math.min(1, e / 0.5) * (e < 1.6 ? 1 : cl(1 - (e - 1.6) / 0.3));
    P.by = -3 * a;
    P.spin = -5 * a;
    P.eyes = e > 0.3 && e < 2 ? "closed" : null;
    P.mouth = e < 0.4 ? 0 : e < 1.0 ? (e - 0.4) / 0.6 : e < 1.6 ? 1 + 0.06 * Math.sin(e * 9) : cl(1 - (e - 1.6) / 0.3);
    if (e > 1.95) P.bx = Math.sin(e * 42) * 1.2 * (1 - cl((e - 1.95) / 0.45));
  } else if (st === "sneeze") {
    if (e < 0.95) {
      const k = cl(e / 0.9);
      P.by = -3 * k;
      P.sy = 1 + 0.1 * k;
      P.spin = -6 * d * k;
      P.eyes = e > 0.45 ? "squint" : null;
      if (e > 0.3) P.bx = Math.sin(e * 34) * 0.8;
    } else if (e < 1.15) {
      const k = cl((e - 0.95) / 0.08);
      P.spin = lerp(-6 * d, 11 * d, k);
      P.bx = 5 * d * k;
      P.sy = 0.86;
      P.eyes = "closed";
      P.mouth = 0.5;
    } else {
      const k = 1 - cl((e - 1.15) / 0.55);
      P.spin = 11 * d * k;
      P.bx = 5 * d * k;
      P.sy = 1 - 0.14 * k;
      P.eyes = e < 1.35 ? "closed" : null;
    }
    P.puff = e > 0.95 ? cl((e - 0.95) / 0.75) : 0;
  } else if (st === "bigsneeze") {
    // Three ah's, then ACHOO! blows him backwards with a spin, and he's dizzy.
    for (const [a, b, m] of [
      [0, 0.6, 0.5],
      [0.7, 1.3, 0.75],
      [1.4, 2.12, 1.05],
    ])
      if (e >= a && e < b) {
        const k = Math.sin(Math.PI * 0.5 * cl(((e - a) / (b - a)) * 1.4));
        P.by = -4 * m * k;
        P.sy = 1 + 0.13 * m * k;
        P.spin = -7 * d * m * k;
        P.eyes = "squint";
        if (m > 1) P.bx = Math.sin(e * 40) * 1.2;
      }
    if (e >= 2.12 && e < 2.8) {
      const k = cl((e - 2.12) / 0.6);
      P.spin = -d * 360 * (1 - Math.pow(1 - k, 3));
      P.sy = 0.84 + 0.16 * k;
      P.eyes = "closed";
      P.mouth = 0.6 * (1 - k);
    }
    if (e >= 2.8) {
      const k = 1 - cl((e - 2.8) / 0.8);
      P.spin = Math.sin(e * 8) * 10 * k;
      P.bx = Math.sin(e * 5) * 3 * k;
      P.eyes = "spiral";
    }
    P.puff = e > 2.12 ? cl((e - 2.12) / 0.9) : 0;
    P.big = true;
  } else if (st === "hiccup") {
    for (const at of [0.2, 1.3, 2.4]) {
      const k = e - at;
      if (k > 0 && k < 0.3) {
        P.by = -7 * sn(k / 0.3);
        P.sy = 1 + 0.08 * sn(k / 0.3);
        P.eyes = "wide";
      }
    }
  } else if (st === "shake") {
    const k = 1 - cl(e / 0.8);
    P.spin = Math.sin(e * 40) * 15 * k;
    P.bx = Math.sin(e * 40) * 2.5 * k;
    P.eyes = "closed";
  } else if (st === "dizzy") {
    const k = 1 - cl(e / 1.6);
    P.spin = Math.sin(e * 7) * 10 * k;
    P.bx = Math.sin(e * 5) * 3 * k;
    P.eyes = "spiral";
  } else if (st === "adore") {
    const k = sn(e / 1.6);
    P.spin = Math.sin(e * 5) * 6 * k;
    P.by = -2 * k;
    P.sy = 1 + 0.04 * Math.sin(e * 7);
    P.eyes = "happy";
  } else if (st === "poof") {
    const k = cl(e / 0.6);
    P.sy = 1 - 0.2 * Math.sin(Math.PI * k) * Math.cos(Math.PI * k * 0.5);
    P.by = -4 * Math.sin(Math.PI * k);
    P.eyes = e < 0.35 ? "closed" : null;
  }
  return P;
}

/** Waiting for room: he shifts his weight while holding his note. */
export function waitPose(e: number): Pose {
  return { bx: Math.sin(e * 2.4) * 2, by: -Math.abs(Math.sin(e * 4.8)) * 1.6, sy: 1, spin: Math.sin(e * 2.4) * 4, eyes: null, mouth: 0, puff: 0, big: false, ended: false };
}

const f = (n: number) => n.toFixed(1);

/** Spiral eyes (dizzy); the other kinds are face.ts's eyesSvg. */
export function spiralEyes(ex: number, ey: number, sp: number, Sc: number, col: string, t: number): string {
  return [-1, 1]
    .map((q) => {
      let p = "";
      for (let i = 0; i <= 16; i++) {
        const a = (i / 16) * Math.PI * 3.2 + t * 9 * q;
        const r = (Sc * 0.085 * i) / 16;
        p += `${i ? "L" : "M"}${f(ex + q * sp + Math.cos(a) * r)} ${f(ey + Math.sin(a) * r)}`;
      }
      return `<path d="${p}" stroke="${col}" stroke-width="${f(Sc * 0.03)}" fill="none" stroke-linecap="round"/>`;
    })
    .join("");
}

/** A sneeze's little cloud. */
export function puffSvg(x: number, y: number, d: number, p: number, Sc: number, ink: string, big: boolean): string {
  if (p <= 0 || p >= 1) return "";
  let s = "";
  const n = big ? 7 : 5;
  for (let i = 0; i < n; i++) {
    const a = (i / (n - 1) - 0.5) * 1.3;
    const r = Sc * (0.25 + p * (big ? 1.5 : 0.9)) * (1 + 0.25 * Math.sin(i * 2.3));
    const rr = Sc * (big ? 0.11 : 0.08) * (0.7 + 0.6 * p) * (1 - p * 0.3);
    s += `<circle cx="${f(x + d * Math.cos(a) * r)}" cy="${f(y + Math.sin(a) * r * 0.7 - p * Sc * 0.15)}" r="${f(rr)}" fill="${ink}" opacity="${f(0.22 * (1 - p))}"/>`;
  }
  return s;
}

type Job = { at: number; fn: () => void };

/** How unprompted drawing by Claude is paced (Free spirit only). */
const DRAW_GAP = 600;

export class Pet {
  shapes: Shapes | null = null;
  private loading: Promise<Shapes> | null = null;

  /** The shape he is (or is turning into, or out of). */
  shape: string | null = null;
  /** How far the morph has got, 0..1. */
  sm = 0;
  sU = 0;
  sLast = -99;
  private unpoofed = true;
  /** A shape he wants but has no room for yet. */
  want: { k: string; until: number } | null = null;
  /** He looks for a spot roomy enough for a shape. */
  roomy = false;
  private q: Job[] = [];
  private qNext = now() + 14;
  private yawned = false;
  /** Waiting for room to say something. */
  wait = false;
  waitAt = 0;
  /** Tapped while waiting: show it anyway. */
  force = false;
  nofit = 0;
  fitT = 0;
  private stroke = 0;
  private strokeT = 0;
  /** A little word over him ("achoo", "hic", "woof"). */
  txt: { s: string; t0: number; d: number } | null = null;
  /** Something he's looking at, for a moment. */
  look: { sel: string; until: number } | null = null;
  private kick = -1;
  /** Which way a sneeze goes. */
  dir = 1;
  private used: Record<string, Record<string, number>> = {};
  private lastK: string | null = null;
  private scrK = "";
  private scrAt = 0;
  private scrSeen: Record<string, number> = {};
  private seenK = "";
  private seenAt: Record<string, number> = {};
  private lastSee = -99;
  private seenNext = 0;
  parade: { list: string[]; i: number; next: number } | null = null;
  private drawing: string | null = null;
  private lastDraw = -DRAW_GAP;

  constructor(private L: LivelyEngine) {}

  /** The shapes chunk; loads it the first time. */
  load(): Promise<Shapes> {
    if (this.shapes) return Promise.resolve(this.shapes);
    this.loading ??= import("./shapes").then((m) => (this.shapes = m));
    return this.loading;
  }

  /** Free for a quirk or a shape: not joined, dragged, dozing, flagging or in the middle of a tip. */
  free(): boolean {
    const L = this.L;
    return (
      L.cx != null &&
      !L.merge &&
      !L.drag &&
      !L.doze &&
      !L.retire &&
      L.st !== "flag" &&
      !(L.bub && L.bub.kind === "tip") &&
      !this.wait &&
      !L.host.thinking()
    );
  }

  private later(dt: number, fn: () => void) {
    this.q.push({ at: now() + dt, fn });
  }

  private freeSpirit() {
    return readFreeSpirit() !== "off";
  }

  /* ---------- shapes ---------- */

  /** Room for a shape: about twice his size clear of everything. */
  shapeRoom(): boolean {
    const L = this.L;
    if (L.cx == null) return false;
    const S = L.S;
    if (L.cy + S / 2 - (S * 1.9) / 2 < L.topLimit() || L.cy + S * 1.6 > innerHeight - 8) return false;
    if (L.cx < 6 || L.cx > innerWidth - S * 1.5) return false;
    return !L.hitsC(L.cx, L.cy, 1.9, L.shields(), 2);
  }

  /** Turns into `k` for 6 to 9 s; with no room he goes looking for some first. */
  shapeShift(k: string, dur?: number): boolean {
    const L = this.L;
    const S = this.shapes;
    if (!S || !k || !S.canDraw(k) || !this.free()) return false;
    if (L.path || !this.shapeRoom()) {
      this.want = { k, until: now() + 10 };
      this.roomy = true;
      if (!L.path) L.choose("idle");
      L.next = now() + 8;
      return false;
    }
    const t = now();
    this.shape = k;
    this.sm = Math.min(this.sm, 0.25);
    this.sU = t + (dur ?? 6 + Math.random() * 3);
    this.sLast = t;
    const ck = this.ctxKey();
    const u = (this.used[ck] ??= {});
    u[k] = (u[k] ?? 0) + 1;
    this.lastK = k;
    this.want = null;
    this.roomy = false;
    L.go("poof");
    feel(0.8, 3);
    const says = S.shapeSays(k);
    if (says) this.txt = { s: says, t0: t + 0.55, d: 1.3 };
    L.next = Math.max(L.next, this.sU + 1);
    return true;
  }

  /** Where we are, for picking a fit and not repeating one. */
  ctxKey(): string {
    const spots = [...document.querySelectorAll<HTMLElement>("[data-tip-spot]")].filter(onScreen).map((el) => el.dataset.tipSpot);
    return `${location.pathname}|${spots.join(",")}`;
  }

  /** Everything that fits what's on screen right now, best first. */
  ctxShapes(): string[] {
    const S = this.shapes;
    if (!S) return [];
    const out: string[] = [];
    const add = (a: (string | null)[] | undefined) => {
      for (const k of a ?? []) if (k && !out.includes(k)) out.push(k);
    };
    const path = location.pathname;
    const h = new Date().getHours();
    if (path === "/") add(h < 11 && h >= 5 ? ["latte", "croissant"] : h >= 18 || h < 5 ? ["moon", "lantern"] : ["sunhat", "latte"]);
    else if (path.startsWith("/approved")) add(["trophy", "medal"]);
    else if (path.startsWith("/studio")) add(["microphone", "books"]);
    else if (path.startsWith("/learning")) add(["books", "lightbulb"]);
    else if (path.startsWith("/projects/")) {
      // What's in the photo on screen (once shoots carry those tags), then the drafts' own words, then one per kind of post.
      for (const el of document.querySelectorAll<HTMLElement>("[data-companion-seen]")) if (onScreen(el)) add((el.dataset.companionSeen ?? "").split(",").map((n) => S.shapeKey(n)));
      const spots = [...document.querySelectorAll<HTMLElement>("[data-tip-spot]")].filter(onScreen);
      for (const el of spots) add(S.textFits((el.textContent ?? "").slice(0, 3000)));
      add(S.textFits(document.querySelector("main h1")?.textContent ?? ""));
      for (const el of spots) add(S.KIND_FITS.find(([r]) => r.test(el.dataset.tipSpot ?? ""))?.[1]);
      if (!spots.length) add(["camera", "filmroll", "sdcard"]);
    }
    const free = this.freeSpirit();
    return out.filter((k) => S.canDraw(k) || free);
  }

  /** The least-used fit for this context; ties go to the better fit. */
  private ctxPick(prefer?: string): string | null {
    const c = this.ctxShapes();
    if (prefer) c.unshift(prefer);
    if (!c.length) return null;
    const u = this.used[this.ctxKey()] ?? {};
    let best: string | null = null;
    let bu = 1e9;
    for (const k of c) {
      const n = (u[k] ?? 0) + (k === this.lastK ? 0.5 : 0);
      if (n < bu) {
        bu = n;
        best = k;
      }
    }
    return best;
  }

  private ctxShift(): boolean {
    const k = this.ctxPick();
    if (!k || !this.shapes) return false;
    if (this.shapes.canDraw(k)) return this.shapeShift(k);
    void this.learn(k, false).then((ok) => {
      if (ok && this.free()) this.shapeShift(k);
    });
    return true;
  }

  /** He notices a thing he likes (in a photo, or in what you typed). Cats: he adores them, and he's a little allergic. */
  sees(k: string, how: "photo" | "word", sel?: string) {
    if (!this.free() || !this.shapes) return;
    const pers = this.L.host.personality();
    const pf = pers === "playful" ? 1.25 : pers === "easy" ? 0.7 : 1;
    if (sel) this.look = { sel, until: now() + 3.2 };
    if (!this.shapes.canDraw(k)) {
      this.later(0.7, () => this.L.go("perk"));
      this.later(1.5, () => {
        this.L.go("adore");
        feel(0.6, 3);
      });
      return;
    }
    if (k === "cat") {
      this.later(0.6, () => this.L.go("perk"));
      this.later(1.3, () => {
        this.L.go("adore");
        feel(0.9, 4);
      });
      this.later(2.7, () => this.L.go(how === "word" ? "sneeze" : "bigsneeze"));
      // Cats are the one thing he always tries to become (well, nearly always).
      this.later(how === "word" ? 4.7 : 6.6, () => {
        if (Math.random() < 0.85 * pf) this.shapeShift("cat");
      });
      return;
    }
    this.later(0.7, () => this.L.go("perk"));
    const ck0 = this.ctxKey();
    this.later(1.5, () => {
      if (this.ctxKey() !== ck0) return this.L.go("adore");
      const pick = this.ctxPick(k) ?? k;
      if (now() - this.sLast > 12 && !(how === "word" && pers === "easy")) this.shapeShift(pick);
      else {
        this.L.go("adore");
        feel(0.7, 3);
      }
    });
  }

  /** You approved a draft: half the time, a heart (only with room). */
  approved() {
    if (this.shape || Math.random() >= 0.5) return;
    setTimeout(() => {
      if (!this.shapes?.canDraw("heart") || !this.free() || !this.shapeRoom()) return;
      this.shape = "heart";
      this.sm = 0;
      this.sU = now() + 1.8;
      this.sLast = now();
      feel(1, 3);
    }, 700);
  }

  /** Claude draws a shape that isn't built in. Unprompted only with Free spirit, and rarely. */
  async learn(k: string, asked: boolean): Promise<boolean | "unavailable"> {
    const S = await this.load();
    if (S.canDraw(k)) return true;
    if (this.drawing) return false;
    if (!asked && (!this.freeSpirit() || now() - this.lastDraw < DRAW_GAP)) return false;
    this.drawing = k;
    this.lastDraw = now();
    try {
      const res = await fetch("/api/companion/shape", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ name: k }) });
      if (res.status === 503) return "unavailable";
      if (!res.ok) return false;
      const { shape } = (await res.json()) as { shape: unknown };
      const { cleanShape } = await import("./shapes/parts");
      const clean = cleanShape(shape);
      if (!clean) return false;
      S.addCustomShape(k, clean);
      return true;
    } catch {
      return false;
    } finally {
      this.drawing = null;
    }
  }

  /** "turn into a giraffe". */
  async ask(noun: string) {
    const L = this.L;
    this.wake();
    const S = await this.load();
    const k = S.shapeKey(noun);
    if (!k) return L.host.say("I don't know that one.", 2200);
    if (!S.canDraw(k)) {
      L.go("ponder");
      L.host.say(`A ${k}? Let me think about that…`, 2600);
      const ok = await this.learn(k, true);
      if (ok !== true) {
        L.go("sad");
        L.host.say(ok === "unavailable" ? "I need Claude to work out new shapes, and it isn't available right now." : `I couldn't work out a ${k}. Try another?`, 3200);
        return;
      }
    }
    this.sLast = -99;
    if (!this.shapeShift(k, 9)) L.host.say(this.free() ? "Give me a moment to find some room." : "Let me finish this first.", 2200);
  }

  /** "show me your shapes": a dozen, one a second or so ("all" for every one). */
  /** You asked him something: he's awake. */
  private wake() {
    this.L.doze = false;
    this.L.last = now();
  }

  async showShapes(all: boolean) {
    this.wake();
    const S = await this.load();
    const ks = [...S.BUILT].sort(() => Math.random() - 0.5);
    const list = all ? ks : ks.slice(0, 12);
    this.parade = { list, i: 0, next: now() + 0.3 };
    this.L.host.say(all ? `All ${list.length} of them. Here goes!` : `Here are a few of my ${S.BUILT.length} shapes.`, 2200);
  }

  /* ---------- waiting for room ---------- */

  setWait(on: boolean) {
    const L = this.L;
    this.wait = on;
    if (on) {
      this.waitAt = now();
      if (L.st === "flag" || QUIRK[L.st]) L.go("rest");
    } else if (L.bub && L.bub.kind !== "msg") {
      L.go("bounce");
      feel(0.5, 2);
    }
  }

  resetWait() {
    this.wait = false;
    this.force = false;
    this.nofit = 0;
    this.fitT = 0;
  }

  /* ---------- petting ---------- */

  /** Slow strokes over him with the mouse: he adores it and purrs. */
  strokeBy(speed: number) {
    const t = now();
    if (speed > 15 && speed < 240) {
      if (t - this.strokeT > 1.2 && this.stroke > 0) this.stroke = 0;
      this.strokeT = t;
      this.stroke += speed * 0.016;
      this.L.next = Math.max(this.L.next, t + 3);
      if (this.stroke > 120 && this.free()) {
        this.stroke = -150;
        this.L.go("adore");
        feel(1, 5);
        this.txt = { s: "purr", t0: t, d: 1.2 };
        noteFeeling("pet");
      }
    } else if (this.stroke < 0 && t - this.strokeT > 4) this.stroke = 0;
  }

  /* ---------- each frame ---------- */

  tick(t: number, dt: number) {
    const L = this.L;
    if (this.q.length && t >= this.q[0].at) {
      // Busy: the rest waits a moment, and is dropped after a few seconds.
      if (!this.free()) {
        if (t - this.q[0].at > 5) this.q = [];
        else this.q.forEach((x) => (x.at += dt));
      } else this.q.shift()!.fn();
    }
    this.paradeTick(t);
    // The shape gives way the moment he has something to tell you.
    if (this.shape && (L.st === "flag" || (L.bub && L.bub.kind !== "msg") || L.merge || L.drag || this.wait)) this.sU = Math.min(this.sU, t);
    const want = this.shape && t < this.sU ? 1 : 0;
    this.sm += (want - this.sm) * Math.min(1, dt * (want ? 6 : 10));
    if (!want && this.shape && this.sm < 0.02) {
      this.shape = null;
      this.sm = 0;
    }
    if (!want && this.shape && this.sm > 0.95 && !this.unpoofed) {
      this.unpoofed = true;
      L.go("poof");
    }
    if (want) this.unpoofed = false;
    if (this.want && t > this.want.until) {
      this.want = null;
      this.roomy = false;
    } else if (this.want && !L.path && this.free() && this.shapeRoom() && Math.hypot(L.cvx, L.cvy) < 40) this.shapeShift(this.want.k);

    if (!this.shapes) {
      // The library loads once he's settled in.
      if (t - L.startedAt > 4) void this.load();
      return;
    }

    // What he sees: a photo on screen that carries tags (new shoots).
    if (t > this.seenNext && location.pathname.startsWith("/projects/")) {
      this.seenNext = t + 0.4;
      const el = [...document.querySelectorAll<HTMLElement>("[data-companion-seen]")].find(onScreen);
      const key = el ? `${location.pathname}:${el.dataset.companionSeen}` : "";
      if (key !== this.seenK) {
        this.seenK = key;
        const k = el ? this.shapes.likeOf(el.dataset.companionSeen ?? "") : null;
        if (el && k && t - (this.seenAt[key] ?? -99) > 75 && t - this.lastSee > 6 && this.free() && !this.shape) {
          this.seenAt[key] = t;
          this.lastSee = t;
          el.dataset.companionLook = "";
          this.sees(k, "photo", `[data-companion-look]`);
          setTimeout(() => delete el.dataset.companionLook, 3500);
        }
      }
    }

    // Arriving somewhere: once settled, something that suits it (at most every 3 min per place).
    const ck = this.ctxKey();
    if (ck !== this.scrK) {
      this.scrK = ck;
      this.scrAt = t;
    }
    const pers = L.host.personality();
    const settle = pers === "playful" ? 3 : pers === "easy" ? 8 : 5;
    if (
      t - this.scrAt > settle &&
      t - (this.scrSeen[ck] ?? -999) > 180 &&
      !this.parade &&
      !this.shape &&
      !this.want &&
      !this.q.length &&
      this.free() &&
      L.st === "rest" &&
      !L.path &&
      t - this.sLast > 20 &&
      t - this.lastSee > 6 &&
      t - L.last > 1.5
    ) {
      this.scrSeen[ck] = t;
      if (this.ctxShapes().length) this.ctxShift();
    }

    // A yawn before he dozes, and little quirks now and then when he's free.
    const idle = t - L.last;
    if (idle < 3) this.yawned = false;
    if (idle > 30 && !this.yawned && this.free() && L.st === "rest" && !L.path) {
      this.yawned = true;
      L.go("yawn");
    }
    if (t > this.qNext) {
      const free = !this.parade && this.free() && (L.st === "rest" || L.st === "perk") && !this.shape && !this.q.length && !L.path && !L.orbit;
      this.qNext = t + (free ? 10 + Math.random() * 16 : 3) * (pers === "playful" ? 0.75 : pers === "easy" ? 1.35 : 1);
      if (free) {
        const h = new Date().getHours();
        const late = h >= 22 || h < 6;
        const w: Record<string, number> = {
          yawn: (late ? 0.35 : 0.14) + (idle > 15 ? 0.2 : 0),
          sneeze: 0.16,
          hiccup: 0.1,
          shake: 0.06,
          shape: this.freeSpirit() ? 0.32 : 0.2,
          nothing: 0.22,
        };
        const tot = Object.values(w).reduce((a, b) => a + b, 0);
        let r = Math.random() * tot;
        let pick = "nothing";
        for (const [k, v] of Object.entries(w)) {
          if ((r -= v) < 0) {
            pick = k;
            break;
          }
        }
        // A shape only when something on screen calls for one: no match, no shape.
        if (pick === "shape") {
          if (t - this.sLast > 20) this.ctxShift();
        } else if (pick !== "nothing") L.go(pick as LivelyState);
      }
    }

    // Hiccups pop a little word each time.
    const e = t - L.t0;
    if (L.st === "hiccup") for (const at of [0.2, 1.3, 2.4]) if (e >= at && e < at + 0.05 && (!this.txt || this.txt.t0 < L.t0 + at - 0.01)) this.txt = { s: "hic", t0: L.t0 + at, d: 0.8 };
    if ((L.st === "sneeze" || L.st === "bigsneeze") && e < 0.05) this.dir = L.gazeX < 0 ? -1 : 1;
    // The big sneeze blows him backwards, to a free spot.
    if (L.st === "bigsneeze" && this.kick !== L.t0 && e >= 2.15 && L.cx != null) {
      this.kick = L.t0;
      const d = this.dir;
      L.path = null;
      const rs = L.shields();
      let back = 20;
      for (const dd of [90, 55, 30])
        if (!L.hitsC(cl(L.cx - d * dd, 8, innerWidth - L.S - 8), L.cy, L.cs, rs, 4)) {
          back = dd;
          break;
        }
      L.cvx += -d * back * 5.6;
      L.cvy -= back * 1.6;
      L.gx = cl(L.cx - d * back, 8, innerWidth - L.S - 8);
      L.gy = L.cy;
      this.txt = { s: "ACHOO!", t0: t, d: 1.1 };
      setTimeout(() => {
        if (L.st === "rest" || L.st === "dizzy") L.choose("near");
      }, 2200);
    }
    if (L.st === "sneeze" && this.kick !== L.t0 && e >= 0.95) {
      this.kick = L.t0;
      this.txt = { s: "achoo", t0: t, d: 0.9 };
    }
  }

  private paradeTick(t: number) {
    const P = this.parade;
    const L = this.L;
    if (!P) return;
    if (L.drag || (L.bub && L.bub.kind !== "msg")) {
      this.parade = null;
      this.sU = Math.min(this.sU, t);
      return;
    }
    if (t < P.next) return;
    if (P.i >= P.list.length) {
      this.parade = null;
      this.sU = t;
      L.go("joy");
      return;
    }
    const k = P.list[P.i++];
    this.shape = k;
    this.sm = Math.min(this.sm, 0.25);
    this.sU = t + 3;
    this.sLast = t;
    L.go("poof");
    const says = this.shapes?.shapeSays(k);
    if (says && Math.random() < 0.4) this.txt = { s: says, t0: t + 0.4, d: 0.9 };
    P.next = t + 1.15;
  }

  /** Dropped stops everything that was waiting. */
  stop() {
    this.q = [];
    this.parade = null;
    this.shape = null;
    this.sm = 0;
    this.want = null;
    this.roomy = false;
    this.resetWait();
  }
}

function onScreen(el: Element) {
  const r = el.getBoundingClientRect();
  return r.width > 2 && r.bottom > 60 && r.top < innerHeight - 80;
}
