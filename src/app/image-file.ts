/** What the first bytes of a picture say, before anything is decoded. No DOM. */
import { PICTURE } from '../data/config';

export interface ImageFile {
  type: 'jpeg' | 'png' | 'webp' | 'gif' | 'bmp';
  width: number;
  height: number;
  /** the file without the note by which way up a camera was held: browsers turn the picture, lazer does not */
  parts: Uint8Array<ArrayBuffer>[];
}

type Head = Omit<ImageFile, 'parts'> & { cut?: [from: number, to: number][] };

/** The kinds lazer reads that browsers do too. Null for others, and for what is damaged at the start or absurdly large. */
export function imageFile(bytes: Uint8Array): ImageFile | null {
  let head: Head | null = null;
  try {
    head = headOf(bytes, new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength));
  } catch (e) {
    if (!(e instanceof RangeError)) throw e; // it ends too early
  }
  if (!head) return null;
  const { type, width, height, cut = [] } = head;
  if (!width || !height || Math.max(width, height) > PICTURE.maxSide || width * height > PICTURE.maxPixels) return null;
  const parts: Uint8Array[] = [];
  let at = 0;
  for (const [from, to] of cut) {
    parts.push(bytes.subarray(at, from));
    at = to;
  }
  return { type, width, height, parts: [...parts, bytes.subarray(at)] as ImageFile['parts'] };
}

/** `eXIf` and `Exif` */
const EXIF = { png: 0x65584966, jpeg: 0x45786966 } as const;

function headOf(bytes: Uint8Array, v: DataView): Head | null {
  const text = (at: number, n: number): string => String.fromCharCode(...bytes.subarray(at, at + n));
  if (v.getUint16(0) === 0xffd8) return jpeg(v);
  if (text(0, 8) === '\x89PNG\r\n\x1a\n') {
    const cut: Head['cut'] = [];
    for (let at = 8; at + 12 <= v.byteLength; ) {
      const next = at + 12 + v.getUint32(at);
      if (v.getUint32(at + 4) === EXIF.png) cut.push([at, next]);
      at = next;
    }
    return { type: 'png', width: v.getUint32(16), height: v.getUint32(20), cut };
  }
  if (text(0, 4) === 'RIFF' && text(8, 4) === 'WEBP') {
    const type = 'webp';
    const kind = text(12, 4);
    if (kind === 'VP8 ') return { type, width: v.getUint16(26, true) & 0x3fff, height: v.getUint16(28, true) & 0x3fff };
    if (kind === 'VP8X') return { type, width: (v.getUint32(24, true) & 0xffffff) + 1, height: (v.getUint32(26, true) >>> 8) + 1 };
    const both = v.getUint32(21, true);
    return kind === 'VP8L' ? { type, width: (both & 0x3fff) + 1, height: ((both >>> 14) & 0x3fff) + 1 } : null;
  }
  if (/^GIF8[79]a/.test(text(0, 6))) return { type: 'gif', width: v.getUint16(6, true), height: v.getUint16(8, true) };
  if (text(0, 2) !== 'BM') return null;
  if (v.getUint32(14, true) === 12) return { type: 'bmp', width: v.getUint16(18, true), height: v.getUint16(20, true) };
  return { type: 'bmp', width: Math.abs(v.getInt32(18, true)), height: Math.abs(v.getInt32(22, true)) };
}

function jpeg(v: DataView): Head | null {
  const cut: Head['cut'] = [];
  for (let at = 2; ; ) {
    if (v.getUint8(at) !== 0xff) return null;
    const marker = v.getUint8(at + 1);
    if (marker === 0xff) {
      at++; // filling
      continue;
    }
    const next = at + 2 + v.getUint16(at + 2);
    // C4, C8 and CC are tables
    if (marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker))
      return { type: 'jpeg', width: v.getUint16(at + 7), height: v.getUint16(at + 5), cut };
    if (marker === 0xe1 && v.getUint32(at + 4) === EXIF.jpeg) cut.push([at, next]);
    at = next;
  }
}

export interface Shape {
  /** width / height; what lies beyond is cut off on both sides */
  minRatio: number;
  maxRatio: number;
  /** no more than this in all */
  pixels: number;
}
/** The part around the middle of a picture that is taken, and the size it gets. */
export function fit({ width, height }: Pick<ImageFile, 'width' | 'height'>, { minRatio, maxRatio, pixels }: Shape): { x: number; y: number; w: number; h: number; width: number; height: number } {
  const w = Math.max(1, Math.min(width, Math.round(height * maxRatio)));
  const h = Math.max(1, Math.min(height, Math.round(w / minRatio)));
  const scale = Math.min(1, Math.sqrt(pixels / (w * h)));
  const size = (px: number): number => Math.max(1, Math.round(px * scale));
  return { x: Math.floor((width - w) / 2), y: Math.floor((height - h) / 2), w, h, width: size(w), height: size(h) };
}
