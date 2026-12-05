/**
 * The shapes he can become (prototype v29 to v35), loaded on demand: 20
 * hand-drawn ones (cat, dog, cup, rocket...), the library of costumes and
 * everyday things photographers shoot (library.json, generated once from the
 * prototype's v32/v33 blocks), 21 geometric bodies his whole body morphs
 * into, and any that Claude drew for you (kept in localStorage cc-shapes).
 *
 * Also the word lists that decide what fits: what's in a photo or a draft,
 * and what suits the screen. Nothing here is random.
 */

import LIBRARY from "./library.json";
import { cleanNoun, partSvg, type Part, type PartPalette, type ShapeParts } from "./parts";

type Anim = "sway" | "flap" | "spin" | "rot" | "bob";
interface LibEntry {
  w?: string;
  s?: string;
  an?: Anim;
  cy?: number;
  geo?: string;
  back?: Part[];
  front?: Part[];
}

const LIB = LIBRARY as Record<string, LibEntry>;

const f = (n: number) => n.toFixed(1);
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;

/** How to paint a shape: his gradient and color, yours, the ink and the page. */
export interface ShapeColors {
  /** His body fill (a gradient url). */
  body: string;
  /** The sheen over a body fill. */
  sheen: string;
  /** His flat color, for strokes. */
  comp: string;
  you: string;
  ink: string;
  ground: string;
}

type Drawn = { back: string; front: string };
type Hand = (t: number, c: ShapeColors, G: (ax: number, ay: number, s: string) => string) => Drawn;

const PINK = "#f3a3b0";
const DK = "rgb(0 0 0 / .22)";
const LIGHT = "#fffdf8";

/* The 20 hand-drawn ones (v29/v30). */
const HAND: Record<string, Hand> = {
  cat: (t, { body: C, comp: c, ink }, G) => {
    const tw = Math.sin(t * 3.2) * 12;
    const ear = Math.sin(t * 0.9) > 0.96 ? 8 : 0;
    return {
      back:
        G(
          26,
          8,
          `<path d="M5 18 L9 -11 L27 5 Z" fill="${C}" stroke="${c}" stroke-width="3" stroke-linejoin="round" transform="rotate(${-ear} 9 10)"/><path d="M10 9 L11.5 -4 L20 4 Z" fill="${PINK}" transform="rotate(${-ear} 9 10)"/><path d="M47 18 L43 -11 L25 5 Z" fill="${C}" stroke="${c}" stroke-width="3" stroke-linejoin="round"/><path d="M42 9 L40.5 -4 L32 4 Z" fill="${PINK}"/>`,
        ) + G(48, 42, `<path d="M47 42 C 66 44, 70 22, 60 12" stroke="${c}" stroke-width="7" fill="none" stroke-linecap="round" transform="rotate(${f(tw)} 47 42)"/>`),
      front: G(
        26,
        36,
        `<path d="M23.5 34.5h5l-2.5 3z" fill="${PINK}" stroke="${PINK}" stroke-width="1.6" stroke-linejoin="round"/><path d="M21.5 40q2.2 2.4 4.5 0q2.3 2.4 4.5 0" stroke="${ink}" stroke-width="1.5" fill="none" stroke-linecap="round" opacity=".75"/>` +
          [-3, 0, 3]
            .map(
              (dy) =>
                `<path d="M12 ${36 + dy}L-6 ${33 + dy * 2.2}" stroke="${ink}" stroke-width="1.3" stroke-linecap="round" opacity=".6"/><path d="M40 ${36 + dy}L58 ${33 + dy * 2.2}" stroke="${ink}" stroke-width="1.3" stroke-linecap="round" opacity=".6"/>`,
            )
            .join(""),
      ),
    };
  },
  dog: (t, { body: C, comp: c, ink }, G) => {
    const wag = Math.sin(t * 16) * 22;
    const fl = Math.sin(t * 2.4) * 5;
    const ear = (x: number, px: number, r: number) =>
      `<ellipse cx="${x}" cy="22" rx="8" ry="15" fill="${C}" transform="rotate(${f(r)} ${px} 8)"/><ellipse cx="${x}" cy="22" rx="8" ry="15" fill="${DK}" transform="rotate(${f(r)} ${px} 8)"/>`;
    return {
      back: G(48, 38, `<path d="M47 38 q10 -6 12 -16" stroke="${c}" stroke-width="6" fill="none" stroke-linecap="round" transform="rotate(${f(wag)} 47 38)"/>`),
      front:
        G(6, 10, ear(2, 6, 18 + fl)) +
        G(46, 10, ear(50, 46, -18 - fl)) +
        G(26, 38, `<ellipse cx="26" cy="35" rx="3.6" ry="2.6" fill="${ink}"/><rect x="23" y="40" width="6" height="${f(8 + Math.sin(t * 9) * 1.5)}" rx="3" fill="${PINK}"/>`),
    };
  },
  cup: (t, { body: C, comp: c, ink }, G) => {
    const steam = [14, 26, 38]
      .map((x, i) => {
        const o = (t * 0.9 + i * 0.33) % 1;
        return `<path d="M${x} ${f(-2 - o * 14)}q-4 -5 0 -10q4 -5 0 -10" stroke="${ink}" stroke-width="2" fill="none" stroke-linecap="round" opacity="${f(0.45 * Math.sin(Math.PI * o))}"/>`;
      })
      .join("");
    return {
      back: G(50, 26, `<path d="M49 14h5a12 12 0 0 1 0 24h-5" stroke="${c}" stroke-width="5.5" fill="none"/>`),
      front: G(26, 52, `<ellipse cx="26" cy="54" rx="34" ry="5" fill="${C}"/><ellipse cx="26" cy="54" rx="34" ry="5" fill="${DK}"/>`) + G(26, 0, steam),
    };
  },
  rocket: (t, { body: C, sheen: H, you: y, ink }, G) => {
    const fk = Math.sin(t * 30) * 3 + Math.sin(t * 17) * 2;
    return {
      back:
        G(26, 10, `<path d="M3 16 Q26 -58 49 16 Z" fill="${C}"/><path d="M3 16 Q26 -58 49 16 Z" fill="${H}"/><circle cx="26" cy="-10" r="3.4" fill="${ink}" opacity=".5"/>`) +
        G(4, 40, `<path d="M3 30 L-11 54 L6 50 Z" fill="${y}"/>`) +
        G(48, 40, `<path d="M49 30 L63 54 L46 50 Z" fill="${y}"/>`),
      front: G(26, 52, `<path d="M15 51 Q26 ${f(76 + fk)} 37 51 Z" fill="#f2a03d"/><path d="M20 51 Q26 ${f(66 + fk * 0.6)} 32 51 Z" fill="#ffd36b"/>`),
    };
  },
  flower: (t, { sheen: H, you: y }, G) => {
    let p = "";
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2 + t * 0.25;
      const x = 26 + Math.cos(a) * 25;
      const y2 = 26 + Math.sin(a) * 25;
      p += `<circle cx="${f(x)}" cy="${f(y2)}" r="12.5" fill="${y}"/><circle cx="${f(x)}" cy="${f(y2)}" r="12.5" fill="${H}"/>`;
    }
    return {
      back: G(26, 26, p) + G(26, 52, `<path d="M26 50 V74" stroke="#3f8f4f" stroke-width="4" stroke-linecap="round"/><ellipse cx="34" cy="66" rx="8" ry="3.6" fill="#4fa860" transform="rotate(-30 34 66)"/>`),
      front: "",
    };
  },
  camera: (t, { body: C, ink }, G) => {
    const flash = t % 3.2 < 0.12;
    return {
      back: G(24, 0, `<rect x="13" y="-9" width="22" height="14" rx="4" fill="${C}"/><rect x="39" y="-5" width="8" height="7" rx="2" fill="${ink}" opacity=".7"/>`),
      front:
        G(26, 30, `<circle cx="26" cy="27" r="17" fill="none" stroke="${ink}" stroke-width="3.2" opacity=".85"/><circle cx="26" cy="27" r="21" fill="none" stroke="${ink}" stroke-width="1.2" opacity=".35"/>`) +
        (flash ? `<rect x="15" y="-7" width="10" height="8" rx="2" fill="#fff" opacity=".95"/>` : ""),
    };
  },
  moto: (t, { ink }, G) => {
    const a = t * 8;
    const spokes = (x: number) =>
      [0, 1, 2]
        .map((i) => {
          const b = a + (i * Math.PI) / 3;
          return `<path d="M${f(x + Math.cos(b) * 8)} ${f(54 + Math.sin(b) * 8)}L${f(x - Math.cos(b) * 8)} ${f(54 - Math.sin(b) * 8)}" stroke="${ink}" stroke-width="1.2" opacity=".6"/>`;
        })
        .join("");
    return {
      back:
        G(46, 4, `<path d="M42 6 L50 -6 h6" stroke="${ink}" stroke-width="3" fill="none" stroke-linecap="round" stroke-linejoin="round"/>`) +
        G(
          -6,
          40,
          [0, 1, 2].map((i) => `<path d="M${-6 - i * 3} ${30 + i * 7}h${f(-8 - ((t * 40 + i * 13) % 10))}" stroke="${ink}" stroke-width="2" stroke-linecap="round" opacity=".3"/>`).join(""),
        ),
      front: G(
        26,
        54,
        `<circle cx="6" cy="54" r="10" fill="none" stroke="${ink}" stroke-width="4"/><circle cx="46" cy="54" r="10" fill="none" stroke="${ink}" stroke-width="4"/>${spokes(6)}${spokes(46)}`,
      ),
    };
  },
  tree: (t, _c, G) => {
    const sw = Math.sin(t * 1.8) * 6;
    return {
      back: G(
        26,
        4,
        `<g transform="rotate(${f(sw)} 26 4)"><path d="M26 4 V-12" stroke="#3f8f4f" stroke-width="3.5" stroke-linecap="round"/><ellipse cx="17" cy="-14" rx="10" ry="5.5" fill="#4fa860" transform="rotate(30 17 -14)"/><ellipse cx="35" cy="-18" rx="11" ry="6" fill="#5cb86d" transform="rotate(-35 35 -18)"/></g>`,
      ),
      front: "",
    };
  },
  bunny: (t, { body: C, ink }, G) => {
    const tw = Math.sin(t * 1.7) * 5;
    const ear = (x: number, r: number) =>
      `<g transform="rotate(${f(r)} ${x} 4)"><ellipse cx="${x}" cy="-14" rx="6.5" ry="19" fill="${C}"/><ellipse cx="${x}" cy="-12" rx="3" ry="13" fill="${PINK}"/></g>`;
    return {
      back: G(26, 4, ear(16, -8 - tw) + ear(36, 8 + tw)),
      front: G(
        26,
        38,
        `<ellipse cx="26" cy="35" rx="2.6" ry="2" fill="${PINK}"/><rect x="23.5" y="39" width="5" height="5" rx="1.2" fill="${LIGHT}" stroke="${ink}" stroke-opacity=".3" stroke-width=".8"/>`,
      ),
    };
  },
  bear: (_t, { body: C, ink }, G) => ({
    back: G(26, 4, `<circle cx="5" cy="4" r="10" fill="${C}"/><circle cx="5" cy="4" r="5" fill="${DK}"/><circle cx="47" cy="4" r="10" fill="${C}"/><circle cx="47" cy="4" r="5" fill="${DK}"/>`),
    front: G(26, 38, `<ellipse cx="26" cy="38" rx="10" ry="7" fill="#f3e6d0"/><ellipse cx="26" cy="35.5" rx="3.6" ry="2.6" fill="${ink}"/>`),
  }),
  bird: (t, { body: C, comp: c, you: y }, G) => {
    const fl = Math.sin(t * 14) * 24;
    return {
      back: G(4, 40, `<path d="M3 34 L-13 28 L-11 46 Z" fill="${y}"/>`),
      front:
        G(10, 30, `<ellipse cx="6" cy="34" rx="13" ry="7.5" fill="${C}" stroke="${DK}" stroke-width="1" transform="rotate(${f(fl)} 14 32)"/>`) +
        G(50, 30, `<path d="M50 26 L63 31 L50 36 Z" fill="#f2a03d"/>`) +
        G(26, 0, `<path d="M24 1 q-2 -9 4 -11 M28 1 q2 -8 8 -8" stroke="${c}" stroke-width="3" fill="none" stroke-linecap="round"/>`),
    };
  },
  fish: (t, { you: y, ink }, G) => {
    const sw = Math.sin(t * 6) * 14;
    const bubbles = [0, 1, 2]
      .map((i) => {
        const o = (t * 0.7 + i * 0.33) % 1;
        return `<circle cx="${f(58 + Math.sin(o * 9 + i) * 3)}" cy="${f(20 - o * 26)}" r="${f(2 + i)}" fill="none" stroke="${ink}" stroke-width="1" opacity="${f(0.45 * (1 - o))}"/>`;
      })
      .join("");
    return {
      back: G(2, 26, `<path d="M3 26 L-16 10 L-12 26 L-16 42 Z" fill="${y}" transform="rotate(${f(sw)} 3 26)"/>`) + G(26, 2, `<path d="M14 3 Q26 -16 40 3 Z" fill="${y}"/>`),
      front: G(58, 20, bubbles),
    };
  },
  astro: (_t, { ink }, G) => ({
    back: G(42, 0, `<path d="M40 2 L47 -14" stroke="${ink}" stroke-width="2.4" stroke-linecap="round"/><circle cx="47" cy="-15" r="3.6" fill="#d6453d"/>`),
    front: G(
      26,
      26,
      `<circle cx="26" cy="27" r="34" fill="#cfe6ff" fill-opacity=".16" stroke="#cfe3f5" stroke-width="3.2"/><path d="M4 12 A26 26 0 0 1 20 -4" stroke="#fff" stroke-width="3" fill="none" stroke-linecap="round" opacity=".8"/>`,
    ),
  }),
  moon: (_t, { ground }, G) => ({
    back: G(
      26,
      26,
      `<circle cx="22" cy="24" r="36" fill="#f3e4a6"/><circle cx="40" cy="12" r="31" fill="${ground}"/><circle cx="-4" cy="40" r="3" fill="#e3cf86"/><circle cx="6" cy="54" r="2.2" fill="#e3cf86"/>`,
    ),
    front: "",
  }),
  plane: (t, { you: y, ink }, G) => {
    const pr = Math.abs(Math.sin(t * 40));
    return {
      back: G(26, 30, `<rect x="-20" y="27" width="92" height="9" rx="4.5" fill="${y}"/><path d="M3 22 L-9 4 L-3 24 Z" fill="${y}"/>`),
      front: G(55, 30, `<ellipse cx="55" cy="30" rx="2.2" ry="${f(2 + 12 * pr)}" fill="${ink}" opacity=".7"/><circle cx="55" cy="30" r="2.4" fill="${ink}"/>`),
    };
  },
  boat: (t, { sheen: H, you: y, ink }, G) => {
    const wv = Math.sin(t * 2.5) * 3;
    return {
      back: G(
        26,
        0,
        `<path d="M27 2 V-32" stroke="${ink}" stroke-width="2.4" stroke-linecap="round"/><path d="M29 -30 L29 -2 L52 -2 Z" fill="${LIGHT}" stroke="${ink}" stroke-opacity=".3"/><path d="M27 -32 l9 3 l-9 3z" fill="#d6453d"/>`,
      ),
      front: G(
        26,
        48,
        `<path d="M-10 40 L62 40 L50 58 L2 58 Z" fill="${y}"/><path d="M-10 40 L62 40 L60 43 L-8 43 Z" fill="${H}"/><path d="M-16 ${f(63 + wv)} q8 -5 16 0 t16 0 t16 0 t16 0 t16 0" stroke="${ink}" stroke-width="2" fill="none" opacity=".35"/>`,
      ),
    };
  },
  car: (_t, { body: C, ink }, G) => ({
    back: G(26, 4, `<path d="M4 8 Q10 -14 26 -14 Q42 -14 48 8 Z" fill="${C}"/><path d="M12 6 Q16 -7 26 -7 Q36 -7 40 6 Z" fill="${LIGHT}" opacity=".55"/>`),
    front:
      G(
        26,
        54,
        `<circle cx="9" cy="53" r="8.5" fill="${ink}"/><circle cx="9" cy="53" r="3.4" fill="${LIGHT}"/><circle cx="43" cy="53" r="8.5" fill="${ink}"/><circle cx="43" cy="53" r="3.4" fill="${LIGHT}"/>`,
      ) + G(52, 36, `<rect x="48" y="33" width="7" height="6" rx="2" fill="#ffd36b"/>`),
  }),
  house: (t, { sheen: H, you: y, ink }, G) => {
    const smoke = [0, 1]
      .map((i) => {
        const o = (t * 0.5 + i * 0.5) % 1;
        return `<circle cx="${f(44 + o * 6)}" cy="${f(-20 - o * 18)}" r="${f(3 + o * 4)}" fill="${ink}" opacity="${f(0.22 * (1 - o))}"/>`;
      })
      .join("");
    return {
      back:
        G(
          26,
          6,
          `<rect x="39" y="-18" width="8" height="16" fill="${y}"/><path d="M-9 13 L26 -21 L61 13 Z" fill="${y}" stroke="${y}" stroke-width="3" stroke-linejoin="round"/><path d="M-9 13 L26 -21 L61 13 Z" fill="${H}"/>`,
        ) + smoke,
      front: G(26, 52, `<rect x="20" y="36" width="12" height="16" rx="3" fill="${ink}" opacity=".55"/><circle cx="29" cy="45" r="1.2" fill="${LIGHT}"/>`),
    };
  },
  mountain: (_t, { you: y }, G) => ({
    back: G(
      26,
      52,
      `<path d="M-18 54 L4 4 L26 54 Z" fill="#8a96a3"/><path d="M14 54 L40 -18 L70 54 Z" fill="${y}"/><path d="M40 -18 L33 2 L38 -2 L42 3 L47 1 Z" fill="${LIGHT}"/><path d="M4 4 L-1 16 L4 13 L9 17 Z" fill="${LIGHT}"/>`,
    ),
    front: "",
  }),
  pagoda: (_t, { sheen: H, you: y, ink }, G) => ({
    back: G(26, 0, `<rect x="24" y="-30" width="4" height="14" rx="1.5" fill="${ink}"/><circle cx="26" cy="-31" r="3" fill="${y}"/>`),
    front: G(
      26,
      0,
      `<path d="M2 -9 Q6 -13 10 -16 L42 -16 Q46 -13 50 -9 Q26 -15 2 -9 Z" fill="${y}" stroke="${y}" stroke-width="2" stroke-linejoin="round"/><path d="M-12 9 Q-4 3 2 -2 L50 -2 Q56 3 64 9 Q26 0 -12 9 Z" fill="${y}" stroke="${y}" stroke-width="2" stroke-linejoin="round"/><path d="M-12 9 Q-4 3 2 -2 L50 -2 Q56 3 64 9 Q26 0 -12 9 Z" fill="${H}"/>`,
    ),
  }),
};

/* ---------- shapes Claude drew for you ---------- */

const CUSTOM_KEY = "cc-shapes";
let custom: Record<string, ShapeParts> | null = null;

function customShapes(): Record<string, ShapeParts> {
  if (custom) return custom;
  try {
    custom = (JSON.parse(localStorage.getItem(CUSTOM_KEY) ?? "{}") as Record<string, ShapeParts>) ?? {};
  } catch {
    custom = {};
  }
  return custom;
}

export function addCustomShape(k: string, parts: ShapeParts): void {
  customShapes()[k] = parts;
  try {
    localStorage.setItem(CUSTOM_KEY, JSON.stringify(custom));
  } catch {
    // Drawn again next time.
  }
}

/* ---------- what's what ---------- */

/** Every built-in shape: the 20 hand-drawn ones first. */
export const BUILT: readonly string[] = [...Object.keys(HAND), ...Object.keys(LIB).filter((k) => !(k in HAND))];

const SAYS: Record<string, string> = { cat: "mrrp", dog: "woof", rocket: "whoosh", camera: "click", moto: "vroom", bear: "grr", bird: "tweet", fish: "blub", plane: "zoom", car: "beep" };

/** The sound he makes as one ("woof"), or "". */
export function shapeSays(k: string): string {
  return SAYS[k] ?? LIB[k]?.s ?? customShapes()[k]?.say ?? "";
}

/** A geometric body (his whole body morphs), or null for a costume. */
export function geoOf(k: string | null): string | null {
  return (k && LIB[k]?.geo) || null;
}

export function canDraw(k: string): boolean {
  return k in HAND || k in LIB || k in customShapes();
}

/** The things he loves most, matched first. */
const LIKE: [string, RegExp][] = [
  ["cat", /\b(cats?|kittens?|kitty|kitties)\b/i],
  ["dog", /\b(dogs?|pupp(y|ies)|puppers?|doggo)\b/i],
  ["bunny", /\b(bunn(y|ies)|rabbits?|hares?)\b/i],
  ["bear", /\b(bears?|teddy)\b/i],
  ["bird", /\b(birds?|pigeons?|seagulls?|gulls?|robins?|sparrows?)\b/i],
  ["fish", /\b(fish|fishes|goldfish|koi|salmon)\b/i],
  ["cup", /\b(coffee( cup)?|cups?|mugs?|lattes?|espresso|cappuccino|flat white|tea)\b/i],
  ["astro", /\b(astronauts?|spacesuits?|space helmet)\b/i],
  ["rocket", /\b(rockets?|launch|shuttle|spaceship)\b/i],
  ["moon", /\b(moon|night sky|stars|galaxy|crescent)\b/i],
  ["plane", /\b(planes?|airplanes?|jets?|aircraft|airport)\b/i],
  ["boat", /\b(boats?|ships?|sail(boat)?s?|kayaks?|lake|harbou?r)\b/i],
  ["car", /\b(cars?|automobiles?)\b/i],
  ["moto", /\b(motorcycles?|motorbikes?|caf[eé] racer)\b/i],
  ["flower", /\b(flowers?|dahlias?|roses?|bouquets?|blooms?|tulips?|daisy|daisies|peon(y|ies))\b/i],
  ["tree", /\b(trees?|plants?|garden|sprout)\b/i],
  ["mountain", /\b(mountains?|hills?|peaks?|volcano(es)?|alps)\b/i],
  ["pagoda", /\b(pagodas?|temples?|palace|shrine)\b/i],
  ["house", /\b(houses?|homes?|cabins?|cottages?|barns?)\b/i],
  ["camera", /\b(cameras?|lens|tripod)\b/i],
];
const LIBLIKE: [string, RegExp][] = Object.keys(LIB)
  .filter((k) => LIB[k].w)
  .map((k) => [k, new RegExp(`\\b(${LIB[k].w})\\b`, "i")]);

/** The shape for a word or a list of words, or null. `everything` adds the whole library to the core list. */
export function likeOf(s: string, everything = true): string | null {
  for (const [k, r] of LIKE) if (r.test(s)) return k;
  if (everything) for (const [k, r] of LIBLIKE) if (r.test(s)) return k;
  return null;
}

/** "turn into a tulip": the exact shape first, then word matches, else the noun itself (for Claude to draw). */
export function shapeKey(noun: string): string | null {
  const n0 = (cleanNoun(noun) ?? "").replace(/[^a-z]/g, "");
  for (const c of [n0, n0.replace(/(es|s)$/, ""), n0.replace(/s$/, "")]) if (c && BUILT.includes(c)) return c;
  return likeOf(noun) ?? cleanNoun(noun);
}

/** Words too common in captions to mean a thing ("you can", "watch this", "the key", "frame it"). */
const CTXSTOP =
  /^(can|cans|watch|key|keys|frame|lock|bell|rock|plate|cap|flag|fire|light|lights|star|stars|heart|hearts|square|circle|plus|arrow|diamond|bat|jar|mouse|ticket|mail|post|phone|table|bar|glasses|cross|dots?|round|launch|second|tiles?|banners?|pills?|bubbles?|love|date|line|map|window|door|chair|road|building|plane|state)$/i;

/** Shapes named in a draft's words, best first (up to 3). */
export function textFits(text: string): string[] {
  const out: string[] = [];
  if (!text) return out;
  for (const [k, r] of [...LIKE, ...LIBLIKE]) {
    if (out.includes(k)) continue;
    const g = new RegExp(r.source, "gi");
    let m: RegExpExecArray | null;
    while ((m = g.exec(text))) {
      if (!CTXSTOP.test(m[0].trim())) {
        out.push(k);
        break;
      }
      if (!m[0]) g.lastIndex++;
    }
    if (out.length >= 3) break;
  }
  return out;
}

/** One shape per kind of post: TikTok gets a clapper, a blog books. */
export const KIND_FITS: [RegExp, string[]][] = [
  [/tiktok|reel/i, ["clapper", "phone"]],
  [/blog/i, ["books", "pencil"]],
  [/newsletter/i, ["mail"]],
  [/listing|shop/i, ["bag", "gift"]],
  [/linkedin/i, ["bowtie", "laptop"]],
];

/* ---------- drawing ---------- */

/** Overshoot easing for the morph. */
export const backOut = (x: number) => {
  const c1 = 1.70158;
  const c3 = c1 + 1;
  return 1 + c3 * Math.pow(x - 1, 3) + c1 * Math.pow(x - 1, 2);
};

/**
 * A shape's add-ons for one frame, in his 52 box: `back` goes behind his
 * body, `front` over it. `m` is how far the morph has got (0..1, may
 * overshoot). Geometric bodies have no add-ons (the body itself morphs).
 */
export function shapeSvg(k: string | null, m: number, t: number, c: ShapeColors): Drawn {
  if (!k || m < 0.01) return { back: "", front: "" };
  const G = (ax: number, ay: number, s: string) => `<g transform="translate(${ax} ${ay}) scale(${f(m)}) translate(${-ax} ${-ay})">${s}</g>`;
  const hand = HAND[k];
  if (hand) return hand(t, c, G);
  const pal: PartPalette = { body: c.body, you: c.you, ink: c.ink, light: LIGHT };
  const P = (a: Part[] | undefined) => (a ?? []).map((x) => partSvg(x, pal)).join("");
  const lib = LIB[k];
  if (lib) {
    if (lib.geo) return { back: "", front: "" };
    const cy = lib.cy ?? -8;
    const an = lib.an ?? "sway";
    const bt =
      an === "sway"
        ? `rotate(${f(Math.sin(t * 2.2) * 3)} 26 26)`
        : an === "flap"
          ? `translate(26 26) scale(${(1 - 0.2 * Math.abs(Math.sin(t * 9))).toFixed(3)} 1) translate(-26 -26)`
          : an === "spin"
            ? `translate(26 0) scale(${Math.cos(t * 16).toFixed(3)} 1) translate(-26 0)`
            : an === "rot"
              ? `rotate(${f((t * 90) % 360)} 26 ${cy})`
              : `translate(0 ${f(Math.sin(t * 2.6) * 2)})`;
    return { back: G(26, 26, `<g transform="${bt}">${P(lib.back)}</g>`), front: G(26, 26, P(lib.front)) };
  }
  const drawn = customShapes()[k];
  if (drawn) return { back: G(26, 26, `<g transform="rotate(${f(Math.sin(t * 2.2) * 3)} 26 26)">${P(drawn.back)}</g>`), front: G(26, 26, P(drawn.front)) };
  return { back: "", front: "" };
}

/* ---------- geometric bodies (v34, v35) ---------- */

type Pt = [number, number];
const GEOU: Record<string, Pt[] | null> = {};

function geoUnit(kind: string): Pt[] | null {
  if (kind in GEOU) return GEOU[kind];
  const reg = (n: number, rot = -Math.PI / 2): Pt[] => [...Array(n)].map((_, i) => [Math.cos(rot + (i * 2 * Math.PI) / n), Math.sin(rot + (i * 2 * Math.PI) / n)]);
  let P: Pt[] | null = null;
  if (kind === "triangle") P = reg(3);
  else if (kind === "diamond") P = [[0, -1], [0.8, 0], [0, 1], [-0.8, 0]];
  else if (kind === "pentagon") P = reg(5);
  else if (kind === "hexagon") P = reg(6, 0);
  else if (kind === "heptagon") P = reg(7);
  else if (kind === "octagon") P = reg(8, Math.PI / 8);
  else if (kind === "nonagon") P = reg(9);
  else if (kind === "decagon") P = reg(10, Math.PI / 10);
  else if (kind === "star")
    P = [...Array(10)].map((_, i) => {
      const a = -Math.PI / 2 + (i * Math.PI) / 5;
      const r = i % 2 ? 0.48 : 1;
      return [Math.cos(a) * r, Math.sin(a) * r] as Pt;
    });
  else if (kind === "heart")
    P = [...Array(72)].map((_, i) => {
      const t = (i / 72) * 2 * Math.PI;
      return [16 * Math.sin(t) ** 3, -(13 * Math.cos(t) - 5 * Math.cos(2 * t) - 2 * Math.cos(3 * t) - Math.cos(4 * t))] as Pt;
    });
  else if (kind === "semicircle")
    P = [...Array(37)].map((_, i) => {
      const a = Math.PI + (i * Math.PI) / 36;
      return [Math.cos(a), Math.sin(a)] as Pt;
    });
  else if (kind === "trapezoid") P = [[-0.55, -0.7], [0.55, -0.7], [1, 0.7], [-1, 0.7]];
  else if (kind === "parallelogram") P = [[-0.55, -0.65], [1, -0.65], [0.55, 0.65], [-1, 0.65]];
  else if (kind === "rectangle") P = [[-1, -0.6], [1, -0.6], [1, 0.6], [-1, 0.6]];
  else if (kind === "square") P = [[-1, -1], [1, -1], [1, 1], [-1, 1]];
  else if (kind === "plus")
    P = [[-0.34, -1], [0.34, -1], [0.34, -0.34], [1, -0.34], [1, 0.34], [0.34, 0.34], [0.34, 1], [-0.34, 1], [-0.34, 0.34], [-1, 0.34], [-1, -0.34], [-0.34, -0.34]];
  else if (kind === "arrow") P = [[-1, -0.32], [0.15, -0.32], [0.15, -0.8], [1, 0], [0.15, 0.8], [0.15, 0.32], [-1, 0.32]];
  else if (kind === "kite") P = [[0, -1], [0.7, -0.3], [0, 1], [-0.7, -0.3]];
  if (P) {
    // Fit to the box, centered.
    let x0 = 1e9;
    let x1 = -1e9;
    let y0 = 1e9;
    let y1 = -1e9;
    for (const [x, y] of P) {
      x0 = Math.min(x0, x);
      x1 = Math.max(x1, x);
      y0 = Math.min(y0, y);
      y1 = Math.max(y1, y);
    }
    const sc = (2 / Math.max(x1 - x0, y1 - y0)) * (kind === "triangle" || kind === "star" || kind === "heart" ? 1.12 : 1);
    const ox = (x0 + x1) / 2;
    const oy = (y0 + y1) / 2;
    P = P.map(([x, y]) => [(x - ox) * sc, (y - oy) * sc]);
  }
  GEOU[kind] = P;
  return P;
}

function rayR(P: Pt[], a: number) {
  const dx = Math.cos(a);
  const dy = Math.sin(a);
  let best = 0;
  for (let i = 0; i < P.length; i++) {
    const [x1, y1] = P[i];
    const [x2, y2] = P[(i + 1) % P.length];
    const ex = x2 - x1;
    const ey = y2 - y1;
    const den = dx * ey - dy * ex;
    if (Math.abs(den) < 1e-9) continue;
    const t = (x1 * ey - y1 * ex) / den;
    const u = (x1 * dy - y1 * dx) / den;
    if (t > 0 && u >= -1e-6 && u <= 1 + 1e-6) best = Math.max(best, t);
  }
  return best || 0.5;
}

function capsuleR(a: number) {
  // A stadium 1 wide, .55 tall.
  const c = Math.cos(a);
  const s = Math.sin(a);
  let lo = 0;
  let hi = 2;
  for (let j = 0; j < 20; j++) {
    const r = (lo + hi) / 2;
    const x = Math.abs(c * r);
    const y = Math.abs(s * r);
    const inside = x <= 0.45 ? y <= 0.55 : Math.hypot(x - 0.45, y) <= 0.55;
    if (inside) lo = r;
    else hi = r;
  }
  return lo;
}

/** The body's radius in direction `a`, from his rounded square (m = 0) to the shape (m = 1). */
function geoR(kind: string, m: number, a: number) {
  const r0 = Math.pow(Math.pow(Math.abs(Math.cos(a)), 5) + Math.pow(Math.abs(Math.sin(a)), 5), -1 / 5);
  const r1 =
    kind === "circle"
      ? 1
      : kind === "oval"
        ? 1 / Math.hypot(Math.cos(a), Math.sin(a) / 0.7)
        : kind === "capsule"
          ? capsuleR(a)
          : rayR(geoUnit(kind) ?? [[-1, -1], [1, -1], [1, 1], [-1, 1]], a);
  return lerp(r0, r1, m);
}

const RAYS = 96;

/** His body as a path partway from the rounded square to the shape. */
export function geoD(kind: string, m: number, mx: number, my: number, hw: number, hh: number): string {
  let d = "";
  for (let i = 0; i < RAYS; i++) {
    const a = (i / RAYS) * 2 * Math.PI - Math.PI / 2;
    const r = geoR(kind, m, a);
    d += `${i ? "L" : "M"}${f(mx + Math.cos(a) * r * hw)} ${f(my + Math.sin(a) * r * hh)}`;
  }
  return `${d}Z`;
}

/** Where his eyes have the most room in each shape. */
const GEOEYE: Record<string, Pt> = {
  kite: [0, -0.28],
  semicircle: [0, 0.12],
  triangle: [0, 0.3],
  star: [0, 0.08],
  heart: [0, -0.12],
  arrow: [-0.25, 0],
  trapezoid: [0, 0.1],
  parallelogram: [0, 0],
  diamond: [0, 0],
  pentagon: [0, 0.05],
};

/** Keeps both eyes (plus a margin) inside the body, sliding them toward its roomiest spot and closer together if needed. */
export function geoEyes(kind: string, m: number, mx: number, my: number, hw: number, hh: number, ex: number, ey: number, sp: number, Sc: number): [number, number, number] {
  if (m < 0.05) return [ex, ey, sp];
  const mg = Sc * 0.115;
  const inside = (x: number, y: number) => {
    const u = (x - mx) / hw;
    const v = (y - my) / hh;
    const r = Math.hypot(u, v);
    return r < 1e-6 || r <= geoR(kind, m, Math.atan2(v, u)) * 0.96;
  };
  const ok = (X: number, Y: number, S: number) => {
    for (const q of [-1, 1])
      for (let k = 0; k < 8; k++) {
        const a = (k * Math.PI) / 4;
        if (!inside(X + q * S + Math.cos(a) * mg, Y + Math.sin(a) * mg)) return false;
      }
    return true;
  };
  if (ok(ex, ey, sp)) return [ex, ey, sp];
  const A = GEOEYE[kind] ?? [0, 0];
  const ax = mx + A[0] * hw;
  const ay = my + A[1] * hh;
  for (let i = 1; i <= 12; i++) {
    const t = i / 12;
    const X = lerp(ex, ax, t);
    const Y = lerp(ey, ay, t);
    const S = lerp(sp, sp * 0.72, Math.max(0, t * 2 - 1));
    if (ok(X, Y, S)) return [X, Y, S];
  }
  return [ax, ay, sp * 0.72];
}
