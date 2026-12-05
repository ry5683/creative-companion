/**
 * The largest JPEG preview inside a DNG (or other TIFF-based RAW) file.
 *
 * Browsers can't develop RAW data, but every DNG carries at least one
 * ready-made JPEG preview, usually full size or close to it, written by the
 * camera or by Lightroom. The app uses that as the working copy (what it
 * shows and what the AI reads); the DNG itself is kept untouched as the
 * original. Returns null when there is no preview a browser can open.
 */

export interface RawPreview {
  /** Where the JPEG starts and how long it is, within the file. */
  offset: number;
  length: number;
  /** The EXIF orientation of the whole image (1 to 8), which the preview doesn't carry itself. */
  orientation: number;
}

const COMPRESSION = 259;
const NEW_SUBFILE_TYPE = 254;
const ORIENTATION = 274;
const STRIP_OFFSETS = 273;
const STRIP_BYTE_COUNTS = 279;
const SUB_IFDS = 330;
const JPEG_IF_OFFSET = 513;
const JPEG_IF_LENGTH = 514;

const MAX_IFDS = 64;

export function findRawPreview(buffer: ArrayBuffer): RawPreview | null {
  const view = new DataView(buffer);
  if (view.byteLength < 8) return null;
  const order = view.getUint16(0);
  if (order !== 0x4949 && order !== 0x4d4d) return null;
  const le = order === 0x4949;
  const u16 = (at: number) => view.getUint16(at, le);
  const u32 = (at: number) => view.getUint32(at, le);
  if (u16(2) !== 42) return null;

  let orientation = 1;
  let best: { offset: number; length: number } | null = null;
  const seen = new Set<number>();
  const queue: { at: number; top: boolean }[] = [{ at: u32(4), top: true }];

  const isJpeg = (offset: number, length: number) =>
    length > 3 &&
    offset + length <= view.byteLength &&
    view.getUint8(offset) === 0xff &&
    view.getUint8(offset + 1) === 0xd8 &&
    // Lossless JPEG (SOF3, used for RAW data) can't be shown; baseline and progressive can.
    !hasLosslessFrame(view, offset, length);

  while (queue.length > 0 && seen.size < MAX_IFDS) {
    const { at, top } = queue.shift()!;
    if (at === 0 || at + 2 > view.byteLength || seen.has(at)) continue;
    seen.add(at);
    const count = u16(at);
    if (at + 2 + count * 12 + 4 > view.byteLength) continue;
    const tags = new Map<number, { type: number; count: number; value: number }>();
    for (let i = 0; i < count; i++) {
      const e = at + 2 + i * 12;
      const type = u16(e + 2);
      const n = u32(e + 4);
      // SHORT values sit in the first two bytes of the value field.
      const value = type === 3 && n === 1 ? u16(e + 8) : u32(e + 8);
      tags.set(u16(e), { type, count: n, value });
    }
    if (top && tags.has(ORIENTATION)) orientation = tags.get(ORIENTATION)!.value || 1;
    const sub = tags.get(SUB_IFDS);
    if (sub) {
      if (sub.count === 1) queue.push({ at: sub.value, top: false });
      else for (let i = 0; i < sub.count && i < MAX_IFDS; i++) {
        const p = sub.value + i * 4;
        if (p + 4 <= view.byteLength) queue.push({ at: u32(p), top: false });
      }
    }
    // The next IFD in the chain (IFD1 often holds a small preview).
    const next = u32(at + 2 + count * 12);
    if (next) queue.push({ at: next, top: false });

    const compression = tags.get(COMPRESSION)?.value;
    const kind = tags.get(NEW_SUBFILE_TYPE)?.value ?? 0;
    let candidate: { offset: number; length: number } | null = null;
    const jo = tags.get(JPEG_IF_OFFSET), jl = tags.get(JPEG_IF_LENGTH);
    if (jo && jl) candidate = { offset: jo.value, length: jl.value };
    else if ((compression === 7 || compression === 6) && (kind & 1) === 1) {
      const so = tags.get(STRIP_OFFSETS), sc = tags.get(STRIP_BYTE_COUNTS);
      // A preview written as one strip; tiled or many-strip images are RAW data.
      if (so && sc && so.count === 1 && sc.count === 1) candidate = { offset: so.value, length: sc.value };
    }
    if (candidate && isJpeg(candidate.offset, candidate.length) && (!best || candidate.length > best.length)) best = candidate;
  }
  return best ? { ...best, orientation: orientation >= 1 && orientation <= 8 ? orientation : 1 } : null;
}

/** True when the JPEG's frame header is lossless (SOF3), which browsers can't decode. */
function hasLosslessFrame(view: DataView, offset: number, length: number): boolean {
  const end = Math.min(offset + length, view.byteLength);
  let p = offset + 2;
  while (p + 4 <= end) {
    if (view.getUint8(p) !== 0xff) return false;
    const marker = view.getUint8(p + 1);
    if (marker === 0xc3) return true;
    if (marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc) return false;
    if (marker === 0xda) return false;
    p += 2 + view.getUint16(p + 2);
  }
  return false;
}

/** True for a DNG by name or type (browsers often send no type for one). */
export function isRaw(file: { name?: string; type: string }): boolean {
  return /^image\/(x-adobe-)?dng$/i.test(file.type) || /\.dng$/i.test(file.name ?? "");
}
