/**
 * Reads a capture of the person's blog: a screenshot, or a screen recording
 * of them scrolling a post from top to bottom, stitched into one tall page.
 * Then measures it: header and footer (kept as real crops), background,
 * text and accent colors, the text column, heading and body sizes, line
 * height, and a crop of a heading and a body line for font matching.
 *
 * Everything runs in the browser and stays on the device. The capture is
 * kept at the source's own resolution, as a stack of tiles, so a phone
 * (iPhone Safari caps one canvas at about 16 MP) never has to shrink it.
 */

import { matchFonts, type FontMatch } from "./fonts";

export const IMG_EXT = ["heic", "heif", "hif", "jpg", "jpeg", "png", "webp", "avif", "gif"];
export const VID_EXT = ["mov", "mp4", "m4v", "3gp", "3g2", "webm", "hevc", "mkv"];
export const CAPTURE_ACCEPT = ["image/*", ...IMG_EXT.map((e) => `.${e}`), "video/*", ...VID_EXT.map((e) => `.${e}`)].join(",");

const ext = (f: File) => (f.name.split(".").pop() ?? "").toLowerCase();

export function captureKind(f: File): "image" | "video" | null {
  const e = ext(f), t = f.type || "";
  if (/^video\//.test(t) || VID_EXT.includes(e)) return "video";
  if (/^image\//.test(t) || IMG_EXT.includes(e)) return "image";
  return null;
}

/* ---------------------------------------------------------------- tiles */

const TILE_H = 4096;

interface Tile {
  c: HTMLCanvasElement;
  y: number;
  h: number;
}

type Source = CanvasImageSource;

function ctx(c: HTMLCanvasElement): CanvasRenderingContext2D {
  const x = c.getContext("2d", { willReadFrequently: true });
  if (!x) throw new Error("This browser couldn't draw the capture.");
  return x;
}

/** A tall image kept as 4096-row tiles at full width. */
export class TileStack {
  readonly tiles: Tile[] = [];
  H = 0;
  constructor(readonly W: number) {}

  add(src: Source, sx: number, sy: number, sw: number, sh: number) {
    let done = 0;
    while (done < sh) {
      let t = this.tiles[this.tiles.length - 1];
      if (!t || t.h >= TILE_H) {
        const c = document.createElement("canvas");
        c.width = this.W;
        c.height = TILE_H;
        t = { c, y: this.H, h: 0 };
        this.tiles.push(t);
      }
      const n = Math.min(sh - done, TILE_H - t.h);
      ctx(t.c).drawImage(src, sx, sy + done, sw, n, 0, t.h, this.W, n);
      t.h += n;
      this.H += n;
      done += n;
    }
  }

  draw(c: CanvasRenderingContext2D, sx: number, sy: number, sw: number, sh: number, dx: number, dy: number, dw: number, dh: number) {
    const k = dh / sh;
    for (const t of this.tiles) {
      const a = Math.max(sy, t.y), b = Math.min(sy + sh, t.y + t.h);
      if (b <= a) continue;
      c.drawImage(t.c, sx, a - t.y, sw, b - a, dx, dy + (a - sy) * k, dw, (b - a) * k);
    }
  }

  crop(y: number, h: number, x = 0, w = this.W): HTMLCanvasElement {
    const c = document.createElement("canvas");
    c.width = Math.max(1, Math.round(w));
    c.height = Math.max(1, Math.round(h));
    this.draw(ctx(c), x, y, w, h, 0, 0, c.width, c.height);
    return c;
  }

  /** Each tile as a lossless PNG, trimmed to the rows it holds. */
  async blobs(): Promise<Blob[]> {
    const out: Blob[] = [];
    for (const t of this.tiles) {
      if (t.h < t.c.height) {
        const c = document.createElement("canvas");
        c.width = this.W;
        c.height = t.h;
        ctx(c).drawImage(t.c, 0, 0);
        t.c.width = t.c.height = 1;
        t.c = c;
      }
      out.push(await png(t.c));
    }
    return out;
  }
}

function png(c: HTMLCanvasElement): Promise<Blob> {
  return new Promise((resolve, reject) => c.toBlob((b) => (b ? resolve(b) : reject(new Error("This browser couldn't keep the capture."))), "image/png"));
}

/* ------------------------------------------------------------ screenshot */

async function decodeImage(file: File): Promise<ImageBitmap | HTMLImageElement> {
  // No resizing: createImageBitmap keeps the file's own pixels.
  try {
    return await createImageBitmap(file);
  } catch {
    // Safari opens HEIC through <img> where createImageBitmap may refuse it.
  }
  return await new Promise((resolve, reject) => {
    const u = URL.createObjectURL(file);
    const im = new Image();
    im.onload = () => {
      URL.revokeObjectURL(u);
      resolve(im);
    };
    im.onerror = () => {
      URL.revokeObjectURL(u);
      reject(new Error("decode"));
    };
    im.src = u;
  });
}

export async function stackFromImage(file: File): Promise<TileStack> {
  const im = await decodeImage(file);
  const w = "naturalWidth" in im ? im.naturalWidth : im.width;
  const h = "naturalHeight" in im ? im.naturalHeight : im.height;
  const st = new TileStack(w);
  st.add(im, 0, 0, w, h);
  if ("close" in im) im.close();
  return st;
}

/* ----------------------------------------------------------------- video */

export function canPlayHevc(): boolean {
  const v = document.createElement("video");
  return !!(v.canPlayType('video/mp4; codecs="hvc1.1.6.L93.B0"') || v.canPlayType('video/mp4; codecs="hev1.1.6.L93.B0"'));
}

export function videoFailMessage(): string {
  return canPlayHevc()
    ? "I couldn't open that video. Try exporting it as MP4."
    : "This browser can't play HEVC, the High Efficiency video iPhones and many Android phones record. Safari plays it, and so do Chrome and Edge on most Macs and Windows PCs. Or set your camera to Most Compatible (H.264).";
}

export class CaptureError extends Error {}

/**
 * Stitches a scrolling screen recording into one tall page, in two passes.
 * 1) Sample frames as small gray thumbnails. Rows that stay the same while
 *    the page moves are phone or browser bars; they are left out. Frames are
 *    lined up using only the middle of the screen, so a toolbar that shows
 *    and hides can't confuse it.
 * 2) Draw the first frame's page area, then only the newly revealed rows from
 *    the middle band of each later frame, then the last frame's remaining
 *    page area down to where the bars begin.
 * `scrolled` is false when the page never seemed to move (first frame only).
 */
export async function stackFromVideo(file: File, progress: (msg: string, pct: number) => void): Promise<{ stack: TileStack; scrolled: boolean }> {
  const url = URL.createObjectURL(file);
  const v = document.createElement("video");
  v.muted = true;
  v.playsInline = true;
  v.preload = "auto";
  v.src = url;
  try {
    await new Promise<void>((resolve, reject) => {
      v.onloadeddata = () => (v.videoWidth ? resolve() : reject(new Error("size")));
      v.onerror = () => reject(new Error("load"));
      setTimeout(() => reject(new Error("timeout")), 7000);
    });
  } catch {
    URL.revokeObjectURL(url);
    throw new CaptureError(videoFailMessage());
  }
  try {
    const dur = Math.min(v.duration || 0, 120);
    const VW = v.videoWidth, VH = v.videoHeight;
    const SW = 64, SH = Math.max(24, Math.round(VH / 3));
    const sc = document.createElement("canvas");
    sc.width = SW;
    sc.height = SH;
    const sx = ctx(sc);
    const seek = (t: number) =>
      new Promise<void>((resolve) => {
        const done = () => {
          v.removeEventListener("seeked", done);
          resolve();
        };
        v.addEventListener("seeked", done);
        v.currentTime = Math.min(t, Math.max(0, dur - 0.04));
      });
    const step = Math.max(dur > 60 ? 0.4 : dur > 20 ? 0.25 : 0.12, dur / 150);
    const times: number[] = [];
    for (let t = 0; t <= dur + 1e-6; t += step) times.push(t);
    const sig: Float32Array[] = [];
    for (let i = 0; i < times.length; i++) {
      await seek(times[i]);
      sx.drawImage(v, 0, 0, SW, SH);
      const d = sx.getImageData(0, 0, SW, SH).data;
      const g = new Float32Array(SW * SH);
      for (let k = 0; k < g.length; k++) g[k] = d[k * 4] * 0.3 + d[k * 4 + 1] * 0.59 + d[k * 4 + 2] * 0.11;
      sig.push(g);
      progress("Watching your video…", 0.05 + (0.45 * i) / times.length);
    }
    const rowDiff = (A: Float32Array, B: Float32Array, ra: number, rb: number) => {
      let e = 0;
      const oa = ra * SW, ob = rb * SW;
      for (let x = 0; x < SW; x++) e += Math.abs(A[oa + x] - B[ob + x]);
      return e / SW;
    };
    // Static rows: unchanged between frames whenever the page itself moved.
    const moving: number[] = [];
    for (let i = 1; i < sig.length; i++) {
      let e = 0;
      for (let r = Math.floor(SH * 0.3); r < Math.floor(SH * 0.7); r++) e += rowDiff(sig[i - 1], sig[i], r, r);
      if (e / (SH * 0.4) > 4) moving.push(i);
    }
    const stat = new Float32Array(SH);
    if (moving.length)
      for (let r = 0; r < SH; r++) {
        let n = 0;
        for (const i of moving) if (rowDiff(sig[i - 1], sig[i], r, r) < 2.5) n++;
        stat[r] = n / moving.length;
      }
    let T = 0;
    while (T < SH * 0.35 && stat[T] >= 0.7) T++;
    if (T) T = Math.min(T + 2, SH);
    let Bt = SH;
    while (Bt > SH * 0.6 && stat[Bt - 1] >= 0.7) Bt--;
    if (Bt < SH) Bt = Math.max(Bt - 2, 0);
    // A bar that slides in and out is never static, so keep well clear of the edges when lining up.
    const area = Bt - T, mT = Math.round(T + area * 0.12), mB = Math.round(Bt - area * 0.28);
    // The smallest shift that fits about as well as the best one, so repeating sections can't make it jump ahead.
    const best = (A: Float32Array, B: Float32Array): number | null => {
      let be = 1e9;
      const E: number[] = [];
      for (let dd = 0; dd <= mB - mT - 4; dd++) {
        let e = 0, n = 0;
        for (let r = mT; r < mB; r += 2) {
          const ra = r + dd;
          if (ra >= Bt) break;
          e += rowDiff(A, B, ra, r);
          n += 2;
        }
        if (n < (mB - mT) * 0.25) break;
        e /= n;
        E.push(e);
        if (e < be) be = e;
      }
      if (be >= 9) return null;
      for (let dd = 0; dd < E.length; dd++) if (E[dd] <= be + 0.6 && (dd === 0 || E[dd] <= E[dd - 1]) && (dd === E.length - 1 || E[dd] <= E[dd + 1])) return dd;
      return null;
    };
    const plan: [number, number][] = [];
    let prev = 0, last = 0;
    for (let i = 1; i < sig.length; i++) {
      const off = best(sig[prev], sig[i]);
      if (off === null || off < 1) continue;
      plan.push([i, off]);
      prev = i;
      last = i;
    }
    // How far down the last frame the page goes: stop where it matches the first frame (bars that are in both).
    // With nothing stitched there is no later frame to compare: keep the whole first frame.
    let tailEnd = Bt;
    for (let r = Bt - 1; plan.length && r > mB; r--) {
      if (rowDiff(sig[last], sig[0], r, r) < 2.5) tailEnd = r;
      else break;
    }
    if (tailEnd < Bt) tailEnd = Math.max(mB, tailEnd - 3);
    const k = VH / SH, rows = (r: number) => Math.round(r * k);
    const out = new TileStack(VW);
    await seek(times[0]);
    out.add(v, 0, rows(T), VW, rows(mB) - rows(T));
    for (let j = 0; j < plan.length && out.H < 40000; j++) {
      const [i, off] = plan[j], hF = rows(off);
      await seek(times[i]);
      out.add(v, 0, rows(mB) - hF, VW, hF);
      progress("Stitching your page together…", 0.5 + (0.45 * j) / Math.max(1, plan.length));
    }
    if (tailEnd > mB) {
      await seek(times[last]);
      out.add(v, 0, rows(mB), VW, rows(tailEnd) - rows(mB));
    }
    return { stack: out, scrolled: plan.length > 0 };
  } finally {
    URL.revokeObjectURL(url);
    v.removeAttribute("src");
    v.load();
  }
}

/* --------------------------------------------------------------- measure */

export type RGB = [number, number, number];

/** What a capture says about the blog's page. Sizes are in the capture's own pixels. */
export interface PageMeasure {
  kind: "screenshot" | "video";
  /** Width and height of the captured page. */
  CW: number;
  CH: number;
  bg: string;
  /** Body text, heading, muted text and accent colors. */
  fg: string;
  hc: string;
  mut: string;
  acc: string;
  /** Text column: left edge and width. */
  colL: number;
  colW: number;
  /** Heading size, body size and line height. */
  hs: number;
  bs: number;
  lh: number;
  /** Heading alignment. */
  ha: "center" | "left";
}

export interface CaptureImages {
  head: Blob;
  foot: Blob | null;
  /** The whole page, as tiles from the top. */
  full: Blob[];
  /** A heading and a few lines of body text, shown beside the font picks. */
  hcrop: Blob | null;
  bcrop: Blob | null;
}

export interface Capture {
  measure: PageMeasure;
  images: CaptureImages;
  fonts: FontMatch | null;
}

const lum = (r: number, g: number, b: number) => {
  const f = (v: number) => ((v /= 255) <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
  return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b);
};
export const contrast = (a: RGB, b: RGB) => {
  const x = lum(...a), y = lum(...b);
  return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
};
export const hex = (a: number[]) => "#" + a.map((v) => Math.round(v).toString(16).padStart(2, "0")).join("");
const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));

/** Measures a stitched page, crops its header, footer and sample lines, then matches its fonts. */
export async function measureCapture(c: TileStack, kind: "screenshot" | "video", progress: (msg: string, pct: number) => void): Promise<Capture> {
  const CW = c.W, CH = c.H;
  // Measured on a small copy: at most 600 px wide and about 7 MP, however tall the page (the full capture stays as it is).
  const k = Math.max(CW / 600, Math.sqrt((CW * CH) / 7_000_000), 1);
  const AW = Math.max(1, Math.round(CW / k)), AH = Math.max(1, Math.round(CH / k));
  const a = document.createElement("canvas");
  a.width = AW;
  a.height = AH;
  const ax = ctx(a);
  c.draw(ax, 0, 0, CW, CH, 0, 0, AW, AH);
  const px = ax.getImageData(0, 0, AW, AH).data;
  // Colors: the most common is the background; the first saturated one that stands out is the accent.
  const B = new Map<number, [number, number, number, number]>();
  for (let i = 0; i < px.length; i += 16) {
    const q = ((px[i] >> 4) << 8) | ((px[i + 1] >> 4) << 4) | (px[i + 2] >> 4);
    let e = B.get(q);
    if (!e) {
      e = [0, 0, 0, 0];
      B.set(q, e);
    }
    e[0]++;
    e[1] += px[i];
    e[2] += px[i + 1];
    e[3] += px[i + 2];
  }
  const LB = [...B.values()].map((e) => ({ n: e[0], c: [e[1] / e[0], e[2] / e[0], e[3] / e[0]] as RGB })).sort((x, y) => y.n - x.n);
  const bg = LB[0].c, tot = (AW * AH) / 4;
  const sat = (q: RGB) => {
    const mx = Math.max(...q), mn = Math.min(...q);
    return mx ? (mx - mn) / mx : 0;
  };
  const acE = LB.find((e) => e.n > tot * 0.0002 && sat(e.c) > 0.35 && contrast(e.c, bg) >= 2.2);
  const dif = (i: number) => Math.abs(px[i] - bg[0]) + Math.abs(px[i + 1] - bg[1]) + Math.abs(px[i + 2] - bg[2]);
  const rowInk = new Int32Array(AH), rowL = new Int32Array(AH).fill(AW), rowR = new Int32Array(AH).fill(-1), rowMean = new Float32Array(AH);
  for (let y = 0; y < AH; y++) {
    let n = 0, m = 0;
    for (let x = 0; x < AW; x++) {
      const i = (y * AW + x) * 4, dd = dif(i);
      m += dd;
      if (dd > 110) {
        n++;
        if (x < rowL[y]) rowL[y] = x;
        if (x > rowR[y]) rowR[y] = x;
      }
    }
    rowInk[y] = n;
    rowMean[y] = m / AW;
  }
  const busy = (y: number) => rowMean[y] > 25 || rowInk[y] > AW * 0.01;
  // Header: the first block, ending where plain background runs for a while.
  let headEnd = 0, seen = false;
  for (let y = 0; y < Math.min(AH, AW * 0.6); y++) {
    if (busy(y)) seen = true;
    else if (seen) {
      let calm = 0;
      for (let yy = y; yy < Math.min(AH, y + 8); yy++) if (!busy(yy)) calm++;
      if (calm >= 8) {
        headEnd = y + 2;
        break;
      }
    }
  }
  if (!headEnd) headEnd = Math.round(AW * 0.1);
  headEnd = Math.min(AH, Math.max(Math.round(AW * 0.05), Math.min(headEnd, Math.round(AW * 0.35))));
  // Footer: a block of a different background reaching the bottom (only a whole page has one).
  let footStart = AH;
  {
    let y = AH - 1;
    while (y > headEnd && rowMean[y] > 60) y--;
    const h = AH - 1 - y;
    // A video is always a whole page; a screenshot only when it is clearly taller than the window (a full-page capture).
    if (h > AH * 0.03 && h < AH * 0.45 && (kind === "video" || CH > CW * 1.5)) footStart = y + 1;
  }
  // Text lines between header and footer.
  type Band = { t: number; h: number; L: number; R: number; c: RGB };
  const bands: Band[] = [];
  let y0 = -1;
  for (let y = headEnd; y < footStart; y++) {
    const inked = rowInk[y] > 0 && rowInk[y] < AW * 0.6;
    if (inked && y0 < 0) y0 = y;
    if ((!inked || y === footStart - 1) && y0 >= 0) {
      const h = y - y0;
      if (h >= 2) {
        let L = AW, R = 0, n = 0, mx = 0;
        const cc = [0, 0, 0];
        const cand: number[] = [];
        for (let yy = y0; yy < y; yy++) {
          L = Math.min(L, rowL[yy]);
          R = Math.max(R, rowR[yy]);
          for (let x = rowL[yy]; x <= rowR[yy]; x++) {
            const i = (yy * AW + x) * 4, dd = dif(i);
            if (dd > mx) mx = dd;
            if (dd > 110) cand.push(i);
          }
        }
        for (const i of cand)
          if (dif(i) >= mx * 0.8) {
            cc[0] += px[i];
            cc[1] += px[i + 1];
            cc[2] += px[i + 2];
            n++;
          }
        bands.push({ t: y0, h, L, R, c: n ? (cc.map((v) => v / n) as RGB) : [30, 30, 30] });
      }
      y0 = -1;
    }
  }
  const txt = bands.filter((q) => q.h < AW * 0.12 && q.R - q.L > AW * 0.04);
  const hs = txt.map((q) => q.h).sort((x, y) => x - y);
  const med = hs.length ? hs[Math.floor(hs.length / 2)] : 8;
  const body = txt.filter((q) => Math.abs(q.h - med) <= Math.max(1, med * 0.3) && q.R - q.L > AW * 0.25);
  const heads = txt.filter((q) => q.h >= med * 1.45 && q.t < headEnd + (footStart - headEnd) * 0.6).sort((x, y) => y.h - x.h);
  const hd = heads[0];
  const median = (arr: number[]) => {
    const v = [...arr].sort((x, y) => x - y);
    return v.length ? v[Math.floor(v.length / 2)] : 0;
  };
  const colL = body.length ? median(body.map((q) => q.L)) : AW * 0.2;
  const colR = body.length ? Math.max(...body.map((q) => q.R)) : AW * 0.8;
  const pitches: number[] = [];
  for (let i = 1; i < body.length; i++) {
    const d = body[i].t - body[i - 1].t;
    if (d > med && d < med * 3) pitches.push(d);
  }
  const pitch = pitches.length ? median(pitches) : med * 1.7;
  const bodyC = body.length ? body[0].c : ([30, 30, 30] as RGB), headC = hd ? hd.c : bodyC;
  progress("Measuring your page…", 0.97);
  const hC = hd ? c.crop(Math.max(0, (hd.t - hd.h * 0.25) * k), hd.h * 1.5 * k, Math.max(0, (hd.L - 6) * k), Math.min(CW, (hd.R - hd.L + 12) * k)) : null;
  const left = Math.max(0, (colL - 4) * k), colWide = Math.min(CW - left, (colR - colL + 8) * k);
  const bC = body.length ? c.crop(Math.max(0, (body[0].t - body[0].h * 0.35) * k), body[0].h * 1.7 * k, left, colWide) : null;
  const bBlock = body.length ? c.crop(Math.max(0, (body[0].t - 2) * k), Math.min(pitch * 2.6, AH - body[0].t) * k, left, colWide) : null;
  const bs = clamp(Math.round(med * k * 1.12), Math.round(CW * 0.008), Math.round(CW * 0.07));
  const measure: PageMeasure = {
    kind,
    CW,
    CH,
    bg: hex(bg),
    fg: hex(bodyC),
    hc: hex(headC),
    mut: hex(bodyC.map((v, i) => v * 0.55 + bg[i] * 0.45)),
    acc: hex(acE ? acE.c : headC),
    colL: Math.round(colL * k),
    colW: Math.round(Math.max(AW * 0.3, colR - colL) * k),
    bs,
    hs: clamp(Math.round((hd ? hd.h : med * 2.2) * k * 1.08), bs + 2, Math.round(CW * 0.16)),
    lh: clamp(Math.round(pitch * k), Math.round(bs * 1.15), Math.round(bs * 2.3)),
    ha: hd && Math.abs((hd.L + hd.R) / 2 - (colL + colR) / 2) < AW * 0.03 && hd.R - hd.L < (colR - colL) * 0.85 ? "center" : "left",
  };
  const images: CaptureImages = {
    head: await png(c.crop(0, headEnd * k)),
    foot: footStart < AH ? await png(c.crop(footStart * k, (AH - footStart) * k)) : null,
    full: await c.blobs(),
    hcrop: hC ? await png(hC) : null,
    bcrop: bBlock ? await png(bBlock) : null,
  };
  progress("Matching your fonts…", 0.98);
  let fonts: FontMatch | null = null;
  try {
    fonts = await matchFonts(hC, bC, (msg) => progress(msg, 0.99));
  } catch (error) {
    console.warn("font matching", error);
  }
  return { measure, images, fonts };
}

/**
 * Reads a screenshot or scrolling video into a measured capture.
 * Throws CaptureError with a message the person can act on.
 */
export async function readCapture(file: File, progress: (msg: string, pct: number) => void): Promise<Capture & { scrolled: boolean }> {
  const kind = captureKind(file);
  if (kind === "video") {
    progress("Opening your video…", 0.02);
    const { stack, scrolled } = await stackFromVideo(file, progress);
    progress("Measuring your page…", 0.96);
    return { ...(await measureCapture(stack, "video", progress)), scrolled };
  }
  if (kind !== "image") throw new CaptureError("I can't open that file. Use a screenshot (PNG, JPEG, HEIC) or a screen recording (MOV or MP4).");
  progress(/hei[cf]|hif/.test(ext(file)) ? "Converting your phone photo…" : "Reading your screenshot…", 0.3);
  let stack: TileStack;
  try {
    stack = await stackFromImage(file);
  } catch {
    throw new CaptureError(
      /hei[cf]|hif/.test(ext(file))
        ? "This browser can't open HEIC screenshots. Try Safari, or save the screenshot as PNG or JPEG."
        : "That screenshot won't open here. Screenshots can be PNG, JPEG, WebP or, in Safari, HEIC.",
    );
  }
  return { ...(await measureCapture(stack, "screenshot", progress)), scrolled: true };
}
