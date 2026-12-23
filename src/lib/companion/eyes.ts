/**
 * His eyes and brows: which ones fit how he feels, and how to draw them.
 *
 * Plain dots are his everyday eyes. Each feeling that matters has its own
 * pair: ^ ^ arcs when he's happy, smiling eyes when he's content, hearts
 * when he adores something, droopy lids when he's sad, tears when he's
 * really hurt, a glare when he's angry, a flat half-lid when he's grumpy,
 * round "O" eyes when something startles him, a wink when he's playful,
 * and closed arcs while he sleeps.
 *
 * Brows are rare on purpose (Ryan, Dec 7): they appear only for a real
 * change of mood (angry, sad or crying, confused), never for everyday
 * looks like content, curious or happy.
 *
 * Used by the bar mark (face.ts) and Lively (lively.ts), so he looks the
 * same docked and flying. Pure: inputs in, SVG out.
 *
 * The rule still holds: how he looks never changes what he says, how good
 * his help is or how fast it comes.
 */

import type { Feelings } from "./feelings";
import type { ExpressionMood } from "./mood";

/** Every pair of eyes he has. */
export type EyeKind =
  | "open"
  | "closed"
  | "sleepy"
  | "happy"
  | "content"
  | "love"
  | "wink"
  | "squint"
  | "wide"
  | "surprised"
  | "confused"
  | "sad"
  | "crying"
  | "angry"
  | "grumpy";

/** Brows only come out for these. */
export type BrowKind = "angry" | "worried" | "confused";

export interface Look {
  eyes: EyeKind;
  /** No brows unless his mood has really changed. */
  brows: BrowKind | null;
  /** How strong the brows are, 0 to 1 (their tilt and opacity). */
  browStrength: number;
  /** Pink cheeks when he's fond of you or adores something, 0 to 1. */
  blush: number;
}

export interface LookInput {
  /** His current state or quirk (rest, joy, sad, adore, flag...). */
  state: string;
  /** A mood set by something that just happened (kind or harsh words, a miss). */
  expression?: ExpressionMood;
  /** His slower feelings. */
  feelings?: Feelings;
  /** The quick mood, -1 (sad) to 1 (happy). */
  mood?: number;
  /** The state's own moment of delight (a joy jump, a flip, the wake hop). */
  happy?: boolean;
  /** Wide-eyed interest (perking up, the start of a barrel roll). */
  wide?: boolean;
  /** Startled: he spotted something, or got a fright. */
  surprised?: boolean;
  /** Asleep. */
  dozing?: boolean;
}

const cl = (v: number, a = 0, b = 1) => Math.max(a, Math.min(b, v));
const f = (n: number) => n.toFixed(1);

/** Above these his feelings show in his eyes, and above the "strong" ones his brows come out too. */
export const SHOWS = 0.35;
export const STRONG = 0.55;
export const TEARS = 0.65;

/** Which eyes and brows fit right now. The moment's own reaction wins, then a recent mood, then his feelings. */
export function lookFor(i: LookInput): Look {
  const fe = i.feelings;
  const blush = fe ? cl((fe.fond - 0.2) / 0.5) * 0.55 : 0;
  const look = (eyes: EyeKind, brows: BrowKind | null = null, browStrength = 0, b = blush): Look => ({ eyes, brows, browStrength, blush: b });
  const hurt = fe?.hurt ?? 0;
  const grumpy = fe?.grumpy ?? 0;
  const st = i.state;

  if (i.dozing) return look("sleepy", null, 0, 0);
  if (st === "adore") return look("love", null, 0, Math.max(blush, 0.45));
  if (i.surprised) return look("surprised");
  if (i.happy) {
    // Playful, a little reaction becomes a wink. The big ones stay ^ ^.
    const small = st === "nod" || st === "flip" || st === "bounce" || st === "happy";
    return look((fe?.playful ?? 0) >= 0.5 && small ? "wink" : "happy");
  }
  if (st === "angry") return look("angry", "angry", Math.max(0.75, grumpy));
  if (st === "sad") return hurt >= TEARS ? look("crying", "worried", Math.max(0.75, hurt)) : look("sad", hurt >= STRONG ? "worried" : null, hurt);
  if (st === "confused") return look("confused", "confused", 1);
  if (i.wide || st === "curious" || st === "perk") return look("wide");

  switch (i.expression) {
    case "angry":
      return look("angry", "angry", Math.max(0.75, grumpy));
    case "sad":
      return look(hurt >= TEARS ? "crying" : "sad", "worried", Math.max(0.75, hurt));
    case "confused":
      return look("confused", "confused", 1);
    case "curious":
      return look("wide");
    case "happy":
      return look("content");
    case "neutral":
    case undefined:
      break; // No strong expression: his longer feelings decide, below.
  }

  if (fe) {
    if (grumpy >= SHOWS && grumpy >= hurt) return grumpy >= STRONG ? look("angry", "angry", grumpy) : look("grumpy");
    if (hurt >= SHOWS) return hurt >= TEARS ? look("crying", "worried", hurt) : look("sad", hurt >= STRONG ? "worried" : null, hurt);
    if (fe.fond >= STRONG || fe.proud >= STRONG) return look("content");
  }
  const g = i.mood ?? 0;
  if (g > 0.45) return look("content");
  if (g < -0.35) return look("sad");
  return look("open");
}

/** A light catchlight on dark eyes, a dark one on cream eyes. */
function shine(color: string): string {
  return /^#f/i.test(color) ? "#191816" : "#fff";
}

/**
 * An eye with a straight lid across the top: `inner` and `outer` say how
 * high the lid sits at each end (1 = the top of a round eye, 0 = the middle).
 * Sad: the inner end high. Angry: the outer end high. Grumpy: both low.
 */
function lidded(cx: number, cy: number, rx: number, ry: number, q: number, inner: number, outer: number): string {
  const xi = cx - q * rx;
  const xo = cx + q * rx;
  const yi = cy - ry * inner;
  const yo = cy - ry * outer;
  const yb = cy + ry;
  return (
    `M${f(xi)} ${f(yi)}L${f(xo)} ${f(yo)}` +
    `C${f(xo)} ${f(cy + ry * 0.6)} ${f(cx + q * rx * 0.55)} ${f(yb)} ${f(cx)} ${f(yb)}` +
    `C${f(cx - q * rx * 0.55)} ${f(yb)} ${f(xi)} ${f(cy + ry * 0.6)} ${f(xi)} ${f(yi)}Z`
  );
}

/** A tear that wells up under the eye, runs down a little way and fades, over and over. */
function tear(x: number, y: number, sc: number, t: number, offset: number): string {
  const p = (((t * 0.8 + offset) % 1) + 1) % 1;
  const r = sc * 0.036 * (0.7 + 0.3 * cl(p * 3));
  const ty = y + p * sc * 0.11;
  const op = cl(1.15 - p * p * 1.2);
  return `<path d="M${f(x)} ${f(ty - r * 1.9)}L${f(x + r * 0.85)} ${f(ty - r * 0.35)}A${f(r)} ${f(r)} 0 1 1 ${f(x - r * 0.85)} ${f(ty - r * 0.35)}Z" fill="#8fd3ff" stroke="#3a87b8" stroke-width="${f(sc * 0.008)}" opacity="${f(op)}"/>`;
}

/**
 * His eyes, drawn at (ex, ey) with the two eyes `spread` apart from the
 * middle. `sc` is the size of his square, `openness` closes them for a
 * blink, and `t` (seconds) runs the tears. `lashes` is for "she"
 * (Settings > Companion): a little sparkle in each eye and two lashes at
 * each outer corner, on every kind of eye but the hearts.
 */
export function eyesSvg(kind: EyeKind, ex: number, ey: number, spread: number, sc: number, color: string, openness = 1, t = 0, lashes = false): string {
  const eyes = plainEyes(kind, ex, ey, spread, sc, color, openness, t);
  if (!lashes || kind === "love") return eyes;
  return eyes + lashesSvg(kind, ex, ey, spread, sc, color, openness);
}

/**
 * Her lashes: two short curved strokes at each eye's outer corner, lifted
 * for open eyes and tipped down for shut ones, plus a sparkle in open
 * eyes so they look a little rounder and cuter.
 */
function lashesSvg(kind: EyeKind, ex: number, ey: number, spread: number, sc: number, color: string, openness: number): string {
  const sw = f(sc * 0.024);
  const shut = kind === "closed" || kind === "sleepy";
  const arc = kind === "happy" || kind === "content";
  const stroke = (x1: number, y1: number, dx: number, dy: number) =>
    `<path d="M${f(x1)} ${f(y1)}q${f(dx * 0.35)} ${f(dy * 0.85)} ${f(dx)} ${f(dy)}" stroke="${color}" stroke-width="${sw}" fill="none" stroke-linecap="round"/>`;
  return [-1, 1]
    .map((q) => {
      const cx = ex + q * spread;
      if (shut) {
        // Shut eyes: lashes hang down from the outer end of the lid.
        const x = cx + q * sc * 0.07;
        const y = ey + sc * 0.012;
        return stroke(x, y, q * sc * 0.04, sc * 0.035) + stroke(x - q * sc * 0.03, y + sc * 0.02, q * sc * 0.02, sc * 0.04);
      }
      // Open (or smiling) eyes: lashes flick up and out from the top outer corner.
      const top = arc ? ey - sc * 0.03 : ey - sc * 0.075 * Math.max(0.35, openness);
      const x = cx + q * sc * (arc ? 0.07 : 0.045);
      const lift = stroke(x, top + sc * 0.012, q * sc * 0.045, -sc * 0.035) + stroke(x + q * sc * 0.012, top + sc * 0.035, q * sc * 0.05, -sc * 0.012);
      const open = !arc && kind !== "squint" && openness > 0.5;
      const sparkle = open ? `<circle cx="${f(cx - q * sc * 0.012 + sc * 0.014)}" cy="${f(ey - sc * 0.03 * openness)}" r="${f(sc * 0.019)}" fill="${shine(color)}" opacity=".9"/>` : "";
      return lift + sparkle;
    })
    .join("");
}

function plainEyes(kind: EyeKind, ex: number, ey: number, spread: number, sc: number, color: string, openness: number, t: number): string {
  const w = sc * 0.075;
  const sw = f(sc * 0.05);
  const rx = sc * 0.06;
  const ry = sc * 0.078 * openness;
  const both = (draw: (q: number, cx: number) => string) => [-1, 1].map((q) => draw(q, ex + q * spread)).join("");
  const arcUp = (cx: number) => `<path d="M${f(cx - sc * 0.08)} ${f(ey + sc * 0.03)}q${f(sc * 0.08)} ${f(-sc * 0.11)} ${f(sc * 0.16)} 0" stroke="${color}" stroke-width="${f(sc * 0.054)}" fill="none" stroke-linecap="round"/>`;
  const dot = (cx: number, k = 1) => `<ellipse cx="${f(cx)}" cy="${f(ey)}" rx="${f(sc * 0.055 * k)}" ry="${f(sc * 0.075 * openness * k)}" fill="${color}"/>`;
  const glint = (cx: number, cy: number, r: number) => (openness > 0.5 ? `<circle cx="${f(cx)}" cy="${f(cy)}" r="${f(r)}" fill="${shine(color)}" opacity=".85"/>` : "");

  switch (kind) {
    case "closed":
      return both((q, cx) => `<path d="M${f(cx - w)} ${f(ey)}q${f(w)} ${f(sc * 0.06)} ${f(2 * w)} 0" stroke="${color}" stroke-width="${sw}" fill="none" stroke-linecap="round"/>`);
    case "sleepy":
      // Peacefully shut, a touch lower and softer than a blink.
      return both((q, cx) => `<path d="M${f(cx - w)} ${f(ey + sc * 0.01)}q${f(w)} ${f(sc * 0.07)} ${f(2 * w)} 0" stroke="${color}" stroke-width="${f(sc * 0.04)}" fill="none" stroke-linecap="round"/>`);
    case "squint":
      return both(
        (q, cx) =>
          `<path d="M${f(cx + q * w * 0.7)} ${f(ey - w)}L${f(cx - q * w * 0.7)} ${f(ey)}L${f(cx + q * w * 0.7)} ${f(ey + w)}" stroke="${color}" stroke-width="${sw}" fill="none" stroke-linecap="round" stroke-linejoin="round"/>`,
      );
    case "happy":
      return both((q, cx) => arcUp(cx));
    case "wink":
      // The eye away from you winks; the other stays open.
      return both((q, cx) => (q > 0 ? arcUp(cx) : dot(cx)));
    case "content": {
      // Smiling eyes: a dome whose lower edge is pushed up by his cheeks.
      const h = sc * 0.085 * Math.max(0.3, openness);
      return both(
        (q, cx) =>
          `<path d="M${f(cx - rx)} ${f(ey + h * 0.35)}C${f(cx - rx)} ${f(ey - h * 1.15)} ${f(cx + rx)} ${f(ey - h * 1.15)} ${f(cx + rx)} ${f(ey + h * 0.35)}Q${f(cx)} ${f(ey - h * 0.2)} ${f(cx - rx)} ${f(ey + h * 0.35)}Z" fill="${color}"/>`,
      );
    }
    case "love": {
      // Hearts, with a little beat.
      const k = sc * 0.1 * (1 + 0.08 * Math.sin(t * 7));
      return both((q, cx) => {
        const y = ey + k * 0.1;
        return `<path d="M${f(cx)} ${f(y + k * 0.85)}C${f(cx - k * 1.15)} ${f(y + k * 0.05)} ${f(cx - k * 0.85)} ${f(y - k * 0.95)} ${f(cx)} ${f(y - k * 0.35)}C${f(cx + k * 0.85)} ${f(y - k * 0.95)} ${f(cx + k * 1.15)} ${f(y + k * 0.05)} ${f(cx)} ${f(y + k * 0.85)}Z" fill="${color}"/>`;
      });
    }
    case "wide":
      return both((q, cx) => dot(cx, 1.3) + glint(cx + sc * 0.022, ey - sc * 0.035 * openness, sc * 0.02));
    case "surprised": {
      // Round "O" eyes with a small pupil.
      const r = sc * 0.08;
      return both(
        (q, cx) =>
          `<ellipse cx="${f(cx)}" cy="${f(ey)}" rx="${f(r)}" ry="${f(r * openness)}" fill="${shine(color)}" fill-opacity=".9" stroke="${color}" stroke-width="${f(sc * 0.032)}"/>` +
          `<circle cx="${f(cx)}" cy="${f(ey)}" r="${f(sc * 0.03 * Math.min(1, openness))}" fill="${color}"/>`,
      );
    }
    case "confused":
      // One eye wide and questioning, the other narrower.
      return (
        `<ellipse cx="${f(ex - spread)}" cy="${f(ey - sc * 0.01)}" rx="${f(sc * 0.068)}" ry="${f(sc * 0.09 * openness)}" fill="${color}"/>` +
        `<ellipse cx="${f(ex + spread)}" cy="${f(ey + sc * 0.01)}" rx="${f(sc * 0.052)}" ry="${f(sc * 0.052 * openness)}" fill="${color}"/>`
      );
    case "sad":
      return both((q, cx) => `<path d="${lidded(cx, ey, rx, ry, q, 0.75, 0.05)}" fill="${color}"/>`);
    case "crying":
      return both(
        (q, cx) =>
          `<path d="${lidded(cx, ey, rx, ry, q, 0.75, 0.05)}" fill="${color}"/>` +
          // Tears run a short way from just inside each eye, which keeps them clear of the cut-out.
          tear(cx - q * rx * 0.3, ey + ry * 0.9, sc, t, q > 0 ? 0 : 0.5),
      );
    case "angry":
      return both((q, cx) => `<path d="${lidded(cx, ey + sc * 0.01, rx, ry, q, 0.05, 0.85)}" fill="${color}"/>`);
    case "grumpy":
      // Unimpressed: a flat, heavy lid halfway down.
      return both((q, cx) => `<path d="${lidded(cx, ey + sc * 0.012, rx * 1.05, ry, q, 0.12, 0.12)}" fill="${color}"/>`);
    case "open":
    default:
      return both((q, cx) => dot(cx));
  }
}

/** His brows (only for a real mood change) and blush. */
export function browsSvg(look: Look, ex: number, ey: number, spread: number, sc: number, ink: string): string {
  let s = "";
  const sw = f(sc * 0.048);
  const y = ey - sc * 0.145;
  const w = sc * 0.085;
  if (look.brows === "confused") {
    // One brow arched high in a question, the other flat and low.
    s += `<path d="M${f(ex - spread - w)} ${f(y - sc * 0.02)}Q${f(ex - spread)} ${f(y - sc * 0.11)} ${f(ex - spread + w)} ${f(y - sc * 0.03)}" stroke="${ink}" stroke-width="${sw}" fill="none" stroke-linecap="round"/>`;
    s += `<path d="M${f(ex + spread - w)} ${f(y + sc * 0.025)}L${f(ex + spread + w)} ${f(y + sc * 0.005)}" stroke="${ink}" stroke-width="${sw}" stroke-linecap="round"/>`;
  } else if (look.brows) {
    // Angry: the inner ends pulled down. Worried: the inner ends lifted.
    const a = cl((look.browStrength - 0.2) / 0.5);
    if (a > 0) {
      const dir = look.brows === "angry" ? 1 : -1;
      const tilt = dir * sc * 0.058 * (0.5 + 0.5 * a);
      s += [-1, 1]
        .map((q) => {
          const inner = ex + q * (spread - w);
          const outer = ex + q * (spread + w);
          return `<path d="M${f(outer)} ${f(y - tilt / 2)}L${f(inner)} ${f(y + tilt / 2)}" stroke="${ink}" stroke-width="${sw}" stroke-linecap="round" opacity="${f(a)}"/>`;
        })
        .join("");
    }
  }
  if (look.blush > 0) {
    s += [-1, 1]
      .map(
        (q) =>
          `<ellipse cx="${f(ex + q * (spread + sc * 0.07))}" cy="${f(ey + sc * 0.12)}" rx="${f(sc * 0.07)}" ry="${f(sc * 0.04)}" fill="#e23a6e" opacity="${f(look.blush)}"/>`,
      )
      .join("");
  }
  return s;
}
