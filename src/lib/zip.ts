import { byName, photoTypeOf, spreadPick } from "./gallery";

/**
 * Opens a ZIP file in the browser, without uploading it and without a
 * library: a client gallery download is one ZIP, often several gigabytes,
 * so only its table of contents and the few photos taken are ever read
 * (Blob.slice), and each is unpacked with the browser's own
 * DecompressionStream. Handles big (ZIP64) files; skips locked
 * (password) entries and kinds of packing other than "stored" and "deflate".
 */

export interface ZipEntry {
  /** The path inside the ZIP, like "Sarah & Tom/IMG_0042.jpg". */
  name: string;
  /** Unpacked size in bytes. */
  size: number;
  /** Unpacks the entry. */
  open(): Promise<Blob>;
}

const EOCD = 0x06054b50;
const ZIP64_LOCATOR = 0x07064b50;
const ZIP64_EOCD = 0x06064b50;
const CENTRAL = 0x02014b50;
const LOCAL = 0x04034b50;
const MAX_COMMENT = 0xffff;
const FULL32 = 0xffffffff;

const notAZip = () => new Error("That file isn't a ZIP I can open.");

async function view(blob: Blob, start: number, end: number): Promise<DataView> {
  return new DataView(await blob.slice(start, end).arrayBuffer());
}

/** A 64-bit number from the file; ZIP files stay well inside JavaScript's safe range. */
const u64 = (v: DataView, at: number) => Number(v.getBigUint64(at, true));

/** Where the table of contents is, and how many entries it holds. */
async function findDirectory(
  blob: Blob,
): Promise<{ offset: number; size: number; count: number }> {
  const tailStart = Math.max(0, blob.size - (22 + MAX_COMMENT));
  const tail = await view(blob, tailStart, blob.size);
  let at = -1;
  for (let i = tail.byteLength - 22; i >= 0; i--) {
    if (tail.getUint32(i, true) === EOCD) {
      at = i;
      break;
    }
  }
  if (at < 0) throw notAZip();
  let count = tail.getUint16(at + 10, true);
  let size = tail.getUint32(at + 12, true);
  let offset = tail.getUint32(at + 16, true);
  // A big ZIP keeps the real numbers in a ZIP64 record, pointed to just before.
  if (
    (offset === FULL32 || size === FULL32 || count === 0xffff) &&
    at >= 20 &&
    tail.getUint32(at - 20, true) === ZIP64_LOCATOR
  ) {
    const where = u64(tail, at - 20 + 8);
    const record = await view(blob, where, where + 56);
    if (record.getUint32(0, true) !== ZIP64_EOCD) throw notAZip();
    count = u64(record, 32);
    size = u64(record, 40);
    offset = u64(record, 48);
  }
  if (offset + size > blob.size) throw notAZip();
  return { offset, size, count };
}

/** The ZIP64 "extra" field: sizes and offset too big for the usual 4 bytes. */
function zip64Extra(
  dir: DataView,
  start: number,
  length: number,
  need: { size: boolean; packed: boolean; local: boolean },
) {
  const out: { size?: number; packed?: number; local?: number } = {};
  let i = start;
  while (i + 4 <= start + length) {
    const id = dir.getUint16(i, true);
    const len = dir.getUint16(i + 2, true);
    if (id === 0x0001) {
      let at = i + 4;
      // Only the numbers that didn't fit are here, always in this order.
      if (need.size) {
        out.size = u64(dir, at);
        at += 8;
      }
      if (need.packed) {
        out.packed = u64(dir, at);
        at += 8;
      }
      if (need.local) out.local = u64(dir, at);
      break;
    }
    i += 4 + len;
  }
  return out;
}

/** Unpacks one entry from where its local header starts. */
async function unpack(
  blob: Blob,
  local: number,
  packed: number,
  method: number,
): Promise<Blob> {
  const header = await view(blob, local, local + 30);
  if (header.getUint32(0, true) !== LOCAL)
    throw new Error("A photo in that ZIP is damaged.");
  const start =
    local + 30 + header.getUint16(26, true) + header.getUint16(28, true);
  const data = blob.slice(start, start + packed);
  if (method === 0) return data;
  return new Response(
    data.stream().pipeThrough(new DecompressionStream("deflate-raw")),
  ).blob();
}

/** Lists what's inside a ZIP (files only, not folders), as written. */
export async function readZip(blob: Blob): Promise<ZipEntry[]> {
  const { offset, size, count } = await findDirectory(blob);
  const dir = await view(blob, offset, offset + size);
  const decoder = new TextDecoder();
  const entries: ZipEntry[] = [];
  let i = 0;
  for (let n = 0; n < count && i + 46 <= dir.byteLength; n++) {
    if (dir.getUint32(i, true) !== CENTRAL) throw notAZip();
    const flags = dir.getUint16(i + 8, true);
    const method = dir.getUint16(i + 10, true);
    let packed = dir.getUint32(i + 20, true);
    let unpacked = dir.getUint32(i + 24, true);
    const nameLength = dir.getUint16(i + 28, true);
    const extraLength = dir.getUint16(i + 30, true);
    const commentLength = dir.getUint16(i + 32, true);
    let local = dir.getUint32(i + 42, true);
    const name = decoder.decode(
      new Uint8Array(dir.buffer, dir.byteOffset + i + 46, nameLength),
    );
    const big = zip64Extra(dir, i + 46 + nameLength, extraLength, {
      size: unpacked === FULL32,
      packed: packed === FULL32,
      local: local === FULL32,
    });
    unpacked = big.size ?? unpacked;
    packed = big.packed ?? packed;
    local = big.local ?? local;
    i += 46 + nameLength + extraLength + commentLength;
    const locked = (flags & 1) === 1;
    if (name.endsWith("/") || locked || (method !== 0 && method !== 8))
      continue;
    entries.push({
      name,
      size: unpacked,
      open: () => unpack(blob, local, packed, method),
    });
  }
  return entries;
}

/** A file is a ZIP by its type or its name. */
export const isZipFile = (f: File) =>
  /zip/i.test(f.type) || /\.zip$/i.test(f.name);

/**
 * The photos in a gallery ZIP, in the gallery's order: all of them when they
 * fit in `room`, or `room` spread from first to last. `total` is how many
 * photos the ZIP holds.
 */
export async function photosFromZip(
  zip: Blob,
  room: number,
): Promise<{ files: File[]; total: number }> {
  const photos = (await readZip(zip))
    .map((entry) => ({ entry, type: photoTypeOf(entry.name) }))
    .filter(
      (p): p is { entry: ZipEntry; type: string } =>
        p.type !== null && p.entry.size > 0,
    )
    .sort((a, b) => byName(a.entry.name, b.entry.name));
  const taking = spreadPick(photos, room);
  const files: File[] = [];
  for (const { entry, type } of taking) {
    const blob = await entry.open();
    files.push(
      new File([blob], entry.name.split("/").pop() ?? entry.name, { type }),
    );
  }
  return { files, total: photos.length };
}

/** What to tell the photographer when a ZIP held more photos than were taken. */
export const zipNote = (total: number, taken: number) =>
  `That ZIP has ${total} photos, so I took ${taken} spread from the first to the last. Remove any you don't want, or drop in a ZIP of just your favorites.`;
