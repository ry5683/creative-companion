/**
 * Finds the Google Fonts a blog uses, from a capture of its page.
 *
 * public/fontindex.json holds a small letter-shape print of every Google
 * Fonts family's styles (rebuilt with scripts/font-index). Matching runs in
 * the browser, in two steps:
 *   1) split a line of the capture into letters and shortlist the 40
 *      families whose letters fit best;
 *   2) load just those letters from Google Fonts, draw them at the capture's
 *      exact size and compare letter by letter.
 * The winner is then loaded in full and drawn once more, so a symbol font or
 * a local font with the same name can't win by accident.
 *
 * Only font names go to Google: the capture itself never leaves the device.
 */

const GABC = "abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ";
const CSS = "https://fonts.googleapis.com/css2?";

/* ------------------------------------------------------------ the index */

interface Variant {
  fi: number;
  w: number;
  it: boolean;
  n: number;
  /** n letters, 20 cells each (5 rows of 4), 0..1. */
  g: Float32Array;
  /** The same with ink evened out, so a heavier or lighter weight still fits. */
  gn: Float32Array;
  /** log of each letter's width over the x-height. */
  lw: Float32Array;
}

export interface Family {
  f: string;
  cat: string;
  /** 0 plain, 1 made for another script first, 2 widely used, 3 left out (symbols, icons). */
  fl: number;
  /** Every weight the family comes in. */
  ws: number[];
}

export interface FontIndex {
  fams: Family[];
  V: Variant[];
  byF: Map<number, Variant[]>;
  byName: Map<string, number>;
}

type RawIndex = { fams: [string, string, string, number, number?][]; vars: [number, number, number, number][]; gz: string };

let loading: Promise<FontIndex> | null = null;
let loaded: FontIndex | null = null;

/** The index, fetched once (about 1.5 MB, only when a capture is read). */
export function fontIndex(): Promise<FontIndex> {
  if (loading) return loading;
  loading = (async () => {
    const r = await fetch("/fontindex.json");
    if (!r.ok) throw new Error(`font index ${r.status}`);
    const j = (await r.json()) as RawIndex;
    const bin = Uint8Array.from(atob(j.gz), (c) => c.charCodeAt(0));
    const raw = new Uint8Array(await new Response(new Blob([bin]).stream().pipeThrough(new DecompressionStream("gzip"))).arrayBuffer());
    const V: Variant[] = [];
    const byF = new Map<number, Variant[]>();
    const skip = new Set(j.fams.map((f, i) => (f[4] === 3 ? i : -1)));
    let o = 0;
    for (const [fi, w, it, n] of j.vars) {
      const g = new Float32Array(n * 20);
      const lw = new Float32Array(n);
      for (let k = 0; k < n; k++) {
        for (let b = 0; b < 10; b++) {
          const by = raw[o++];
          g[k * 20 + b * 2] = (by >> 4) / 15;
          g[k * 20 + b * 2 + 1] = (by & 15) / 15;
        }
        lw[k] = raw[o++] / 40 - 3;
      }
      if (skip.has(fi)) continue;
      const gn = g.slice();
      for (let k = 0; k < n; k++) normalize(gn, k * 20, 20);
      const e: Variant = { fi, w, it: !!it, n, g, gn, lw };
      V.push(e);
      const list = byF.get(fi);
      if (list) list.push(e);
      else byF.set(fi, [e]);
    }
    loaded = {
      fams: j.fams.map(([f, cat, ws, , fl]) => ({ f, cat, fl: fl ?? 0, ws: String(ws || "").split(",").filter(Boolean).map(Number) })),
      V,
      byF,
      byName: new Map(j.fams.map(([f], i) => [f, i])),
    };
    return loaded;
  })();
  loading.catch(() => {
    loading = null;
  });
  return loading;
}

function normalize(g: Float32Array, o: number, n: number) {
  let m = 0;
  for (let i = 0; i < n; i++) m += g[o + i];
  m = m / n || 1;
  for (let i = 0; i < n; i++) g[o + i] = (g[o + i] / m) * 0.25;
}

/** Every family name a person can pick, for the "any Google Font" box. */
export async function fontNames(): Promise<string[]> {
  const I = await fontIndex();
  return I.fams.filter((x) => x.fl !== 3).map((x) => x.f);
}

/** The family a typed name means: exact first, then the first that starts with it. */
export function findFont(names: string[], typed: string): string | null {
  const q = typed.trim().toLowerCase();
  if (!q) return null;
  return names.find((n) => n.toLowerCase() === q) ?? names.find((n) => n.toLowerCase().startsWith(q)) ?? null;
}

/* ------------------------------------------------------- loading fonts */

/** Google Fonts stylesheet for exactly the styles a family has (asking for one it lacks breaks the sheet). */
export function familySpec(I: FontIndex, fi: number): string {
  const vs = I.byF.get(fi) ?? [];
  const f = I.fams[fi].f;
  const anyI = vs.some((v) => v.it);
  const t = [...new Set(vs.map((v) => `${v.it ? 1 : 0},${v.w}`))].sort((a, b) => +a[0] - +b[0] || +a.slice(2) - +b.slice(2));
  return `family=${f.replace(/ /g, "+")}:${anyI ? `ital,wght@${t.join(";")}` : `wght@${t.map((s) => s.slice(2)).join(";")}`}`;
}

const sheets = new Map<string, Promise<boolean>>();

function sheet(query: string): Promise<boolean> {
  const known = sheets.get(query);
  if (known) return known;
  const p = new Promise<boolean>((resolve) => {
    const l = document.createElement("link");
    l.rel = "stylesheet";
    l.href = CSS + query;
    l.onload = () => resolve(true);
    l.onerror = () => {
      l.remove();
      sheets.delete(query);
      resolve(false);
    };
    document.head.appendChild(l);
  });
  sheets.set(query, p);
  return p;
}

const shortlisted = new Set<number>();

/** Just the letters the matcher draws, for each shortlisted family, eight families per request. */
async function loadLetters(I: FontIndex, ids: number[]) {
  ids = ids.filter((i) => !shortlisted.has(i));
  const batches: number[][] = [];
  for (let i = 0; i < ids.length; i += 8) batches.push(ids.slice(i, i + 8));
  await Promise.all(
    batches.map(async (b) => {
      const txt = [...new Set(GABC + " 0123456789·" + b.map((i) => I.fams[i].f).join(""))].join("");
      const tail = `&text=${encodeURIComponent(txt)}&display=block`;
      if (await sheet(b.map((i) => familySpec(I, i)).join("&") + tail)) {
        b.forEach((i) => shortlisted.add(i));
        return;
      }
      // One family can spoil a batch: ask one by one, and remember only those that came.
      await Promise.all(b.map(async (i) => (await sheet(familySpec(I, i) + tail)) && shortlisted.add(i)));
    }),
  );
}

/**
 * Loads a family in full so a preview can use it, and resolves true once
 * the stylesheet holding `style` has arrived. Families the index knows get
 * exactly their styles; any other (one read from a connected site, or a
 * saved pick before the index is fetched) is asked for its common styles
 * plus the exact one wanted.
 */
export function loadGoogleFont(f: string | null | undefined, style: { w?: number; i?: boolean } = {}): Promise<boolean> {
  if (!f || typeof document === "undefined") return Promise.resolve(false);
  const name = f.replace(/ /g, "+");
  const w = style.w ?? 400, it = style.i ? 1 : 0;
  const I = loaded;
  const fi = I?.byName.get(f);
  if (I && fi !== undefined) {
    const main = sheet(familySpec(I, fi) + "&display=swap");
    const ws = I.fams[fi].ws.filter((x) => x >= 100);
    // Every upright weight it comes in (headings are often 500 or 600).
    const weights = ws.length > 1 ? sheet(`family=${name}:wght@${ws.join(";")}&display=swap`) : null;
    const inMain = (I.byF.get(fi) ?? []).some((v) => v.w === w && v.it === !!it);
    return inMain || !weights ? main : weights.then((ok) => ok || main);
  }
  // A style the family lacks makes Google refuse the whole sheet, so each ask stands alone.
  const common = sheet(`family=${name}:ital,wght@0,400;0,700;1,400&display=swap`).then((ok) => ok || sheet(`family=${name}&display=swap`));
  if (w === 400 && !it) return common;
  const exact = sheet(`family=${name}:ital,wght@${it},${w}&display=swap`);
  return Promise.all([common, exact]).then(([a, b]) => b || a);
}

const loadAll = (specs: string[]) => Promise.all(specs.map((s) => document.fonts.load(s, "aHx").then((r) => r.length > 0, () => false)));

/* ------------------------------------------------------ reading pixels */

interface Ink {
  w: number;
  h: number;
  /** How far each pixel is from the background, 0..1. */
  v: Float32Array;
}

function ctx2d(cv: HTMLCanvasElement): CanvasRenderingContext2D {
  const c = cv.getContext("2d", { willReadFrequently: true });
  if (!c) throw new Error("canvas");
  return c;
}

/** The background is what runs along the top and bottom edges. */
function edgeColor(d: Uint8ClampedArray, w: number, h: number): [number, number, number] {
  let r = 0, g = 0, b = 0, n = 0;
  for (let x = 0; x < w; x++)
    for (const y of [0, h - 1]) {
      const i = (y * w + x) * 4;
      r += d[i];
      g += d[i + 1];
      b += d[i + 2];
      n++;
    }
  return [r / n, g / n, b / n];
}

function ink(cv: HTMLCanvasElement): Ink | null {
  const w = cv.width, h = cv.height;
  if (w < 2 || h < 2) return null;
  const d = ctx2d(cv).getImageData(0, 0, w, h).data;
  const [br, bg, bb] = edgeColor(d, w, h);
  const v = new Float32Array(w * h);
  let mx = 0;
  for (let i = 0; i < w * h; i++) {
    const q = Math.abs(d[i * 4] - br) + Math.abs(d[i * 4 + 1] - bg) + Math.abs(d[i * 4 + 2] - bb);
    v[i] = q;
    if (q > mx) mx = q;
  }
  if (mx < 60) return null;
  for (let i = 0; i < w * h; i++) v[i] = Math.min(1, v[i] / mx);
  return { w, h, v };
}

/** Features of a whole line: slant, stroke weight, contrast, x-height, packing, coverage. */
export interface LineFeatures {
  slant: number;
  weight: number;
  contrast: number;
  xr: number;
  pack: number;
  cover: number;
  irr: number;
  core: number;
  /** x-height in pixels. */
  xhPx: number;
  /** An all-caps line (no x-height to size by). */
  caps: boolean;
}

export function lineFeatures(cv: HTMLCanvasElement): LineFeatures | null {
  const w = cv.width, h = cv.height;
  if (w < 8 || h < 6) return null;
  const d = ctx2d(cv).getImageData(0, 0, w, h).data;
  const [br, bg, bb] = edgeColor(d, w, h);
  const df = new Float32Array(w * h);
  let mx = 0;
  for (let i = 0; i < w * h; i++) {
    const v = Math.abs(d[i * 4] - br) + Math.abs(d[i * 4 + 1] - bg) + Math.abs(d[i * 4 + 2] - bb);
    df[i] = v;
    if (v > mx) mx = v;
  }
  if (mx < 60) return null;
  const m = new Uint8Array(w * h);
  let total = 0, x0 = w, x1 = 0, y0 = h, y1 = 0;
  for (let i = 0; i < w * h; i++)
    if (df[i] > mx * 0.45) {
      m[i] = 1;
      total++;
      const x = i % w, y = (i / w) | 0;
      if (x < x0) x0 = x;
      if (x > x1) x1 = x;
      if (y < y0) y0 = y;
      if (y > y1) y1 = y;
    }
  if (total < 30) return null;
  const H = y1 - y0 + 1;
  const rows = new Float32Array(H);
  let rmax = 0;
  for (let y = y0; y <= y1; y++) {
    let n = 0;
    for (let x = x0; x <= x1; x++) n += m[y * w + x];
    rows[y - y0] = n;
    if (n > rmax) rmax = n;
  }
  let cs = -1, ce = -1;
  for (let y = 0; y < H; y++)
    if (rows[y] > rmax * 0.42) {
      if (cs < 0) cs = y;
      ce = y;
    }
  const xh = Math.max(2, ce - cs + 1);
  let best = 0, bs = -1;
  for (let a = -0.45; a <= 0.45; a += 0.03) {
    const col = new Float32Array(w + H * 2);
    for (let y = y0; y <= y1; y++) {
      const off = Math.round((y - (y0 + cs + xh)) * a) + H;
      for (let x = x0; x <= x1; x++) if (m[y * w + x]) col[x + off]++;
    }
    let s2 = 0;
    for (const c of col) s2 += c * c;
    if (s2 > bs) {
      bs = s2;
      best = a;
    }
  }
  const hr: number[] = [], vr: number[] = [];
  let stems = 0;
  for (let y = y0 + cs; y <= y0 + ce; y++) {
    let r = 0;
    for (let x = x0; x <= x1 + 1; x++) {
      const on = x <= x1 && m[y * w + x];
      if (on) {
        if (!r) stems++;
        r++;
      } else if (r) {
        hr.push(r);
        r = 0;
      }
    }
  }
  for (let x = x0; x <= x1; x++) {
    let r = 0;
    for (let y = y0 + cs; y <= y0 + ce + 1; y++) {
      const on = y <= y0 + ce && m[y * w + x];
      if (on) r++;
      else if (r) {
        vr.push(r);
        r = 0;
      }
    }
  }
  const med = (a: number[]) => {
    if (!a.length) return 1;
    a.sort((p, q) => p - q);
    return a[Math.floor(a.length * 0.5)];
  };
  const sv = med(hr), sh = med(vr.filter((v) => v < xh * 0.6));
  const mean = (a: number[]) => a.reduce((p, q) => p + q, 0) / Math.max(1, a.length);
  const hm = mean(hr);
  const irr = Math.sqrt(mean(hr.map((v) => (v - hm) ** 2))) / Math.max(1, hm);
  let coreInk = 0;
  for (let y = cs; y <= ce; y++) coreInk += rows[y];
  return {
    slant: best,
    weight: sv / xh,
    contrast: Math.log(Math.max(0.2, sv / Math.max(1, sh))),
    xr: xh / H,
    pack: stems / Math.max(1, ce - cs + 1) / ((x1 - x0 + 1) / xh),
    cover: total / ((x1 - x0 + 1) * H),
    irr,
    core: coreInk / total,
    xhPx: xh,
    caps: xh / H > 0.8,
  };
}

interface Glyph {
  /** 20 rows x 12 columns, anchored to the baseline and x-height. */
  g: Float32Array;
  /** Width over x-height. */
  wr: number;
}

interface Line {
  G: Glyph[];
  xh: number;
}

/** Letters of one line, each sampled on a 20x12 grid anchored to the baseline and x-height (or cap height). */
function readLine(cv: HTMLCanvasElement, known?: { xh: number; base: number }): Line | null {
  const M = ink(cv);
  if (!M) return null;
  const { w, h, v } = M;
  const m = new Uint8Array(w * h);
  for (let i = 0; i < w * h; i++) m[i] = v[i] > 0.45 ? 1 : 0;
  const rows = new Float32Array(h);
  let rmax = 0;
  for (let y = 0; y < h; y++) {
    let n = 0;
    for (let x = 0; x < w; x++) n += m[y * w + x];
    rows[y] = n;
    if (n > rmax) rmax = n;
  }
  if (!rmax) return null;
  let cs = -1, ce = -1;
  for (let y = 0; y < h; y++)
    if (rows[y] > rmax * 0.42) {
      if (cs < 0) cs = y;
      ce = y;
    }
  let xh = Math.max(2, ce - cs + 1), base = ce + 1;
  if (known) {
    xh = known.xh;
    base = known.base;
  }
  type Comp = { x0: number; x1: number; y0: number; y1: number; n: number };
  const lab = new Int32Array(w * h).fill(-1);
  const comps: Comp[] = [];
  const st: number[] = [];
  for (let i = 0; i < w * h; i++) {
    if (!m[i] || lab[i] >= 0) continue;
    const c: Comp = { x0: w, x1: 0, y0: h, y1: 0, n: 0 };
    const id = comps.length;
    comps.push(c);
    lab[i] = id;
    st.push(i);
    while (st.length) {
      const j = st.pop()!;
      const x = j % w, y = (j / w) | 0;
      c.n++;
      if (x < c.x0) c.x0 = x;
      if (x > c.x1) c.x1 = x;
      if (y < c.y0) c.y0 = y;
      if (y > c.y1) c.y1 = y;
      for (let dy = -1; dy <= 1; dy++)
        for (let dx = -1; dx <= 1; dx++) {
          const xx = x + dx, yy = y + dy;
          if (xx < 0 || yy < 0 || xx >= w || yy >= h) continue;
          const k = yy * w + xx;
          if (m[k] && lab[k] < 0) {
            lab[k] = id;
            st.push(k);
          }
        }
    }
  }
  // Join the dot of an i or j (and accents) to the letter below it.
  const out: Comp[] = [];
  for (const c of comps.filter((c) => c.n >= 2).sort((a, b) => a.x0 - b.x0)) {
    const p = out[out.length - 1];
    if (p) {
      const ov = Math.min(p.x1, c.x1) - Math.max(p.x0, c.x0) + 1;
      const mw = Math.min(p.x1 - p.x0, c.x1 - c.x0) + 1;
      if (ov > mw * 0.6 && (c.y1 < p.y0 + 2 || p.y1 < c.y0 + 2)) {
        p.x0 = Math.min(p.x0, c.x0);
        p.x1 = Math.max(p.x1, c.x1);
        p.y0 = Math.min(p.y0, c.y0);
        p.y1 = Math.max(p.y1, c.y1);
        p.n += c.n;
        continue;
      }
    }
    out.push({ ...c });
  }
  const top = base - 1.9 * xh, bot = base + 0.75 * xh;
  const G: Glyph[] = [];
  for (const c of out) {
    const gw = c.x1 - c.x0 + 1, gh = c.y1 - c.y0 + 1;
    if (gh < xh * 0.4 && gw < xh * 0.4) continue;
    if (gw > xh * 2.6 || c.y1 < base - xh * 1.2) continue;
    const g = new Float32Array(240);
    const sy = (bot - top) / 20, sx = gw / 12;
    for (let r = 0; r < 20; r++)
      for (let q = 0; q < 12; q++) {
        const ya = top + r * sy, yb = ya + sy, xa = c.x0 + q * sx, xb = xa + sx;
        let s = 0, a = 0;
        for (let y = Math.floor(ya); y < Math.ceil(yb); y++) {
          if (y < 0 || y >= h) continue;
          const wy = Math.min(yb, y + 1) - Math.max(ya, y);
          for (let x = Math.floor(xa); x < Math.ceil(xb); x++) {
            if (x < c.x0 || x > c.x1) continue;
            const wx = Math.min(xb, x + 1) - Math.max(xa, x);
            s += v[y * w + x] * wx * wy;
            a += wx * wy;
          }
        }
        g[r * 12 + q] = a ? s / a : 0;
      }
    G.push({ g, wr: gw / xh });
  }
  return { G, xh };
}

function glyphDist(a: Glyph, b: Glyph): number {
  let s = 0;
  for (let i = 0; i < 240; i++) s += Math.abs(a.g[i] - b.g[i]);
  return s / 240 + Math.abs(Math.log(a.wr / b.wr)) * 0.35;
}

/** Each captured letter finds its closest letter in the candidate; the best three quarters count. */
function score(cap: Glyph[], cand: Glyph[]): number {
  const ds = cap
    .map((g) => {
      let b = 1e9;
      for (const c of cand) {
        const d = glyphDist(g, c);
        if (d < b) b = d;
      }
      return b;
    })
    .sort((p, q) => p - q);
  const n = Math.max(1, Math.ceil(ds.length * 0.75));
  let s = 0;
  for (let i = 0; i < n; i++) s += ds[i];
  return s / n;
}

/** A candidate's alphabet, spaced so no letters touch, sized so its x-height (or cap height) matches the capture. */
function alphabet(f: string, wt: number, it: boolean, xh: number, caps: boolean): Glyph[] | null {
  const set = caps ? GABC.slice(26) : GABC;
  const ff = (s: number) => `${it ? "italic " : ""}${wt} ${s}px "${f}"`;
  const pc = document.createElement("canvas").getContext("2d");
  if (!pc) return null;
  pc.font = ff(100);
  const xr = (pc.measureText(caps ? "H" : "x").actualBoundingBoxAscent || 50) / 100;
  const sz = Math.max(4, xh / xr);
  const c = document.createElement("canvas");
  c.width = Math.ceil(sz * 1.6 * (set.length + 2));
  c.height = Math.ceil(sz * 2.4);
  const x = ctx2d(c);
  x.fillStyle = "#fff";
  x.fillRect(0, 0, c.width, c.height);
  x.fillStyle = "#000";
  x.font = ff(sz);
  x.textBaseline = "alphabetic";
  let X = sz * 0.3;
  for (const ch of set) {
    x.fillText(ch, X, sz * 1.75);
    X += sz * 1.6;
  }
  const r = readLine(c, { xh, base: sz * 1.75 });
  return r ? r.G : null;
}

/** An all-caps line has no x-height to size by, so it is read at a few likely x-heights. */
function readings(cv: HTMLCanvasElement, line: Line, ft: LineFeatures | null): Glyph[][] {
  if (!ft?.caps) return [line.G];
  const M = ink(cv);
  if (!M) return [line.G];
  const capH = line.xh;
  const { w, h, v } = M;
  const rows = new Float32Array(h);
  let rmax = 0;
  for (let y = 0; y < h; y++) {
    let n = 0;
    for (let x = 0; x < w; x++) n += v[y * w + x] > 0.45 ? 1 : 0;
    rows[y] = n;
    if (n > rmax) rmax = n;
  }
  let ce = -1;
  for (let y = 0; y < h; y++) if (rows[y] > rmax * 0.42) ce = y;
  const base = ce + 1;
  return [0.5, 0.58, 0.66, 0.74, 1].map((r) => readLine(cv, { xh: capH * r, base })?.G ?? line.G);
}

/* ---------------------------------------------------------- shortlist */

interface Shortlist {
  ids: number[];
  /** How each family fit with ink evened out, relative to the best (1 = best). */
  s1: Map<number, number>;
}

const pause = () => new Promise((r) => setTimeout(r, 0));

/** Two scores per family: letter shapes as they are, and with ink evened out. The shortlist mixes the best of both. */
async function shortlist(I: FontIndex, sets: Glyph[][], K: number): Promise<Shortlist> {
  const best = new Map<number, number>(), bestN = new Map<number, number>();
  for (const cg of sets) await shortlistOne(I, cg, best, bestN);
  const sorted = (m: Map<number, number>) => [...m.entries()].sort((a, b) => a[1] - b[1]);
  const a = sorted(bestN), b = sorted(best);
  const out: number[] = [];
  for (const [fi] of a.slice(0, Math.round(K * 0.75))) out.push(fi);
  for (const [fi] of b) {
    if (out.length >= K) break;
    if (!out.includes(fi)) out.push(fi);
  }
  const s1 = new Map(a.map(([fi, d]) => [fi, d / (a[0]?.[1] || 1)]));
  return { ids: out, s1 };
}

async function shortlistOne(I: FontIndex, cg: Glyph[], best: Map<number, number>, bestN: Map<number, number>) {
  const P = cg.map((x) => {
    const o = new Float32Array(20);
    for (let r = 0; r < 20; r++) for (let q = 0; q < 12; q++) o[((r / 4) | 0) * 4 + ((q / 3) | 0)] += x.g[r * 12 + q] / 12;
    for (let i = 0; i < 20; i++) o[i] = Math.round(Math.min(1, o[i]) * 15) / 15;
    const on = o.slice();
    normalize(on, 0, 20);
    return { o, on, lw: Math.log(x.wr) };
  });
  const ds = new Float32Array(P.length);
  const n75 = Math.max(1, Math.ceil(P.length * 0.75));
  const one = (v: Variant, G: Float32Array, key: "o" | "on", map: Map<number, number>) => {
    for (let a = 0; a < P.length; a++) {
      const p = P[a][key], pl = P[a].lw;
      let b = 1e9;
      for (let k = 0; k < v.n; k++) {
        let s = 0;
        const off = k * 20;
        for (let i = 0; i < 20; i++) s += Math.abs(p[i] - G[off + i]);
        s = s / 20 + Math.abs(pl - v.lw[k]) * 0.35;
        if (s < b) b = s;
      }
      ds[a] = b;
    }
    ds.sort();
    let s = 0;
    for (let i = 0; i < n75; i++) s += ds[i];
    s /= n75;
    const q = map.get(v.fi);
    if (q === undefined || s < q) map.set(v.fi, s);
  };
  let t0 = performance.now();
  for (const v of I.V) {
    one(v, v.g, "o", best);
    one(v, v.gn, "on", bestN);
    // Yield now and then so the page (and the companion) keeps moving.
    if (performance.now() - t0 > 40) {
      await pause();
      t0 = performance.now();
    }
  }
}

/* -------------------------------------------------------------- ranking */

export interface FontPick {
  f: string;
  w: number;
  i: boolean;
}

interface Ranked extends FontPick {
  raw: number;
  d: number;
  k?: number;
}

/* Families made for another script score a touch worse, widely used ones a touch better, so a near-tie goes to the likelier font. */
const LEAN = 0.5;
const bias = (F: Family) => (F.fl === 1 ? 1.08 : F.fl === 2 ? 0.97 : 1);

async function rank(I: FontIndex, cap: Line, sl: Shortlist, caps: boolean): Promise<Ranked[]> {
  const out: Ranked[] = [];
  const todo: [Family, Variant][] = [];
  for (const fi of sl.ids) for (const v of I.byF.get(fi) ?? []) todo.push([I.fams[fi], v]);
  const ok = await loadAll(todo.map(([F, v]) => `${v.it ? "italic " : ""}${v.w} 40px "${F.f}"`));
  todo.forEach(([F, v], k) => {
    if (!ok[k]) return;
    const G = alphabet(F.f, v.w, v.it, cap.xh, caps);
    if (G?.length) {
      const r = score(cap.G, G);
      out.push({ f: F.f, w: v.w, i: v.it, raw: r, d: r * bias(F) });
    }
  });
  const order = () => {
    const m = Math.min(...out.map((o) => o.d)) || 1;
    for (const o of out) o.k = o.d / m + LEAN * ((sl.s1.get(I.byName.get(o.f) ?? -1) || 1.6) - 1);
    out.sort((p, q) => (p.k ?? 0) - (q.k ?? 0));
    const seen = new Set<string>();
    return out.filter((o) => !seen.has(o.f) && seen.add(o.f));
  };
  // The closest dozen also try every weight they come in (headings are often 500 or 600).
  const extra: [number, number[]][] = [];
  for (const o of order().slice(0, 12)) {
    const fi = I.byName.get(o.f);
    if (fi === undefined) continue;
    const have = new Set((I.byF.get(fi) ?? []).filter((v) => !v.it).map((v) => v.w));
    const ws = I.fams[fi].ws.filter((w) => w >= 300 && w <= 900 && !have.has(w));
    if (ws.length) extra.push([fi, ws]);
  }
  await Promise.all(extra.map(([fi, ws]) => sheet(`family=${I.fams[fi].f.replace(/ /g, "+")}:wght@${ws.join(";")}&text=${encodeURIComponent(GABC)}&display=block`)));
  const ex = extra.flatMap(([fi, ws]) => ws.map((w) => [I.fams[fi], w] as const));
  const ok2 = await loadAll(ex.map(([F, w]) => `${w} 40px "${F.f}"`));
  ex.forEach(([F, w], k) => {
    if (!ok2[k]) return;
    const G = alphabet(F.f, w, false, cap.xh, caps);
    if (G?.length) {
      const r = score(cap.G, G);
      out.push({ f: F.f, w, i: false, raw: r, d: r * bias(F) });
    }
  });
  return order();
}

/** Last check, on this device: load the winner in full and draw it again. If it no longer matches, the next takes its place. */
async function verify(list: Ranked[], cap: Line, caps: boolean) {
  for (let k = 0; k < Math.min(5, list.length); k++) {
    const o = list[k];
    // Wait for the full font (not just the letters already loaded for matching).
    if (!(await Promise.race([loadGoogleFont(o.f, { w: o.w, i: o.i }), new Promise<boolean>((r) => setTimeout(() => r(false), 4000))]))) continue;
    const spec = `${o.i ? "italic " : ""}${o.w} 40px "${o.f}"`;
    const ok = await Promise.race([
      document.fonts.load(spec, "Aaé").then((r) => r.length > 0, () => false),
      new Promise<boolean>((r) => setTimeout(() => r(false), 4000)),
    ]);
    if (!ok) continue;
    const G = alphabet(o.f, o.w, o.i, cap.xh, caps);
    const sc = G?.length ? score(cap.G, G) : 9;
    if (sc <= o.raw * 1.5 + 0.02) {
      if (k) {
        list.splice(k, 1);
        list.unshift(o);
      }
      return;
    }
  }
}

export interface FontMatch {
  head: FontPick[];
  body: FontPick[];
  /** How many families were compared. */
  all: number;
  /** Body x-height in the capture, in pixels (small text matches less closely). */
  bodyXh: number | null;
}

/**
 * Ranks every Google Fonts family against a heading crop and a body-text
 * crop. Null when neither crop has enough letters to read.
 */
export async function matchFonts(
  hC: HTMLCanvasElement | null,
  bC: HTMLCanvasElement | null,
  progress: (msg: string) => void = () => {},
): Promise<FontMatch | null> {
  const I = await fontIndex();
  const fh = hC && lineFeatures(hC), fb = bC && lineFeatures(bC);
  const gh = hC && readLine(hC), gb = bC && readLine(bC);
  const okh = !!(hC && gh && gh.G.length >= 3), okb = !!(bC && gb && gb.G.length >= 4);
  if (!okh && !okb) return null;
  progress(`Comparing your letters with ${I.fams.length.toLocaleString("en-US")} Google Fonts…`);
  const none: Shortlist = { ids: [], s1: new Map() };
  const sh = okh ? await shortlist(I, readings(hC!, gh!, fh), 40) : none;
  const sb = okb ? await shortlist(I, readings(bC!, gb!, fb), 40) : none;
  progress("Trying the closest ones at your exact size…");
  await loadLetters(I, [...new Set([...sh.ids, ...sb.ids])]);
  const head = okh ? await rank(I, gh!, sh, !!fh?.caps) : [];
  const body = okb ? await rank(I, gb!, sb, !!fb?.caps) : [];
  if (okh) await verify(head, gh!, !!fh?.caps);
  if (okb) await verify(body, gb!, !!fb?.caps);
  const strip = (l: Ranked[]): FontPick[] => l.slice(0, 10).map(({ f, w, i }) => ({ f, w, i }));
  return { head: strip(head), body: strip(body), all: I.fams.filter((x) => x.fl !== 3).length, bodyXh: fb ? fb.xhPx : null };
}

/** Just the letters of a family's own name, so a chip can show it in its own face. */
export function previewFontName(f: string): void {
  if (!f || typeof document === "undefined") return;
  void sheet(`family=${f.replace(/ /g, "+")}&text=${encodeURIComponent(f + " ·closest")}&display=swap`);
}
