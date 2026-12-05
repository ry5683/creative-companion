/**
 * The parts a shape is made of, in his 52 x 52 box (body x 0..52, y 0..52,
 * eyes near (19, 24) and (33, 24)). Parts may reach about 70 units outside.
 *
 * Shared by the built-in library and by shapes Claude draws on request. A
 * drawn shape is only ever data: every number, path command and color is
 * checked here and the SVG is rebuilt from it, never taken as markup.
 */

/** body = his color, you = your color, ink, light, none, or a #rrggbb hex. */
export type PartColor = string;

interface Paint {
  fill?: PartColor | null;
  stroke?: PartColor | null;
  sw?: number;
  op?: number;
}

export type Part = Paint &
  (
    | { t: "circle"; cx: number; cy: number; r: number }
    | { t: "ellipse"; cx: number; cy: number; rx: number; ry: number; rot?: number }
    | { t: "rect"; x: number; y: number; w: number; h: number; rx?: number }
    | { t: "path"; d: string }
    | { t: "poly"; pts: number[] }
  );

export interface ShapeParts {
  back: Part[];
  front: Part[];
  /** A short sound he makes as one ("woof"), or empty. */
  say: string;
}

/** What each color word draws with. */
export interface PartPalette {
  body: string;
  you: string;
  ink: string;
  light: string;
}

const f = (n: number) => (Math.round(n * 10) / 10).toString();
const cl = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));
const COLOR = /^(body|you|ink|light|none|#[0-9a-f]{6})$/i;

function paint(c: PartColor | null | undefined, p: PartPalette): string {
  if (c === "body") return p.body;
  if (c === "you") return p.you;
  if (c === "ink") return p.ink;
  if (c === "light") return p.light;
  if (c && /^#[0-9a-f]{6}$/i.test(c)) return c;
  return "none";
}

/** One part as SVG. */
export function partSvg(x: Part, p: PartPalette): string {
  const stroke = x.stroke && x.stroke !== "none";
  const st =
    `fill="${paint(x.fill, p)}"` +
    (stroke ? ` stroke="${paint(x.stroke, p)}" stroke-width="${f(cl(Number(x.sw) || 2, 0.5, 8))}" stroke-linecap="round" stroke-linejoin="round"` : "") +
    (x.op != null ? ` opacity="${f(cl(Number(x.op), 0, 1))}"` : "");
  switch (x.t) {
    case "circle":
      return `<circle cx="${f(x.cx)}" cy="${f(x.cy)}" r="${f(x.r)}" ${st}/>`;
    case "ellipse":
      return `<ellipse cx="${f(x.cx)}" cy="${f(x.cy)}" rx="${f(x.rx)}" ry="${f(x.ry)}"${x.rot ? ` transform="rotate(${f(x.rot)} ${f(x.cx)} ${f(x.cy)})"` : ""} ${st}/>`;
    case "rect":
      return `<rect x="${f(x.x)}" y="${f(x.y)}" width="${f(x.w)}" height="${f(x.h)}" rx="${f(x.rx ?? 0)}" ${st}/>`;
    case "path":
      return `<path d="${x.d}" ${st}/>`;
    case "poly":
      return `<polygon points="${x.pts.map(f).join(" ")}" ${st}/>`;
  }
}

const NUM = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v) && v >= -70 && v <= 122;
const PATH = /^[MLHVQCSTAZmlhvqcstaz0-9 .,\-]+$/;

/** One part from untrusted JSON, or null when anything about it is off. */
function cleanPart(x: unknown): Part | null {
  if (!x || typeof x !== "object") return null;
  const o = x as Record<string, unknown>;
  const color = (v: unknown) => (typeof v === "string" && COLOR.test(v) ? v.toLowerCase() : null);
  const base: Paint = { fill: color(o.fill) ?? "body" };
  const stroke = color(o.stroke);
  if (stroke && stroke !== "none") {
    base.stroke = stroke;
    if (NUM(o.sw)) base.sw = cl(o.sw, 0.5, 8);
  }
  if (typeof o.op === "number" && Number.isFinite(o.op)) base.op = cl(o.op, 0, 1);
  if (o.t === "circle") {
    if (![o.cx, o.cy, o.r].every(NUM) || (o.r as number) <= 0) return null;
    return { ...base, t: "circle", cx: o.cx as number, cy: o.cy as number, r: o.r as number };
  }
  if (o.t === "ellipse") {
    if (![o.cx, o.cy, o.rx, o.ry].every(NUM)) return null;
    return { ...base, t: "ellipse", cx: o.cx as number, cy: o.cy as number, rx: o.rx as number, ry: o.ry as number, rot: NUM(o.rot) ? o.rot : 0 };
  }
  if (o.t === "rect") {
    if (![o.x, o.y, o.w, o.h].every(NUM)) return null;
    return { ...base, t: "rect", x: o.x as number, y: o.y as number, w: o.w as number, h: o.h as number, rx: NUM(o.rx) ? o.rx : 0 };
  }
  if (o.t === "path") {
    const d = o.d;
    if (typeof d !== "string" || d.length > 700 || !PATH.test(d)) return null;
    if ((d.match(/-?\d+(\.\d+)?/g) ?? []).some((n) => Math.abs(Number(n)) > 122)) return null;
    return { ...base, t: "path", d };
  }
  if (o.t === "poly") {
    const pts = o.pts;
    if (!Array.isArray(pts) || pts.length < 6 || pts.length > 40 || !pts.every(NUM)) return null;
    return { ...base, t: "poly", pts: pts as number[] };
  }
  return null;
}

/**
 * A costume from untrusted JSON: at most 14 parts behind him and 10 over
 * him, at least 2 in all. Null when there's not enough left to draw.
 */
export function cleanShape(j: unknown): ShapeParts | null {
  if (!j || typeof j !== "object") return null;
  const o = j as Record<string, unknown>;
  const list = (v: unknown, n: number) => (Array.isArray(v) ? v : []).map(cleanPart).filter((p): p is Part => !!p).slice(0, n);
  const back = list(o.back, 14);
  const front = list(o.front, 10);
  if (back.length + front.length < 2) return null;
  const say = typeof o.say === "string" ? o.say.replace(/[^a-z!.? ]/gi, "").trim().slice(0, 10) : "";
  return { back, front, say };
}

/** "a Giraffe!" -> "giraffe"; null for anything that isn't a short plain name. */
export function cleanNoun(noun: string): string | null {
  const n = String(noun || "")
    .toLowerCase()
    .replace(/[^a-z \-]/g, "")
    .replace(/^(an?|the|some)\s+/, "")
    .trim()
    .replace(/\s+/g, " ");
  return n.length > 1 && n.length <= 24 ? n : null;
}
