/** Reads the list of a zip. File contents stay packed until they are asked for. */
import { inflateSync } from 'fflate';
import { ZIP } from '../numbers';
import { crc32 } from './crc32';

export type ZipErrorCode =
  | 'not-zip'
  | 'corrupt'
  | 'zip64'
  | 'encrypted'
  | 'multi-disk'
  | 'bad-path'
  | 'too-big'
  | 'bomb'
  /** one file uses a packing other than store or deflate */
  | 'method'
  /** one file does not match its size or checksum */
  | 'bad-data';

export class ZipError extends Error {
  constructor(
    readonly code: ZipErrorCode,
    message: string = code,
  ) {
    super(message);
    this.name = 'ZipError';
  }
}

export interface ZipEntry {
  /** place in the archive; the key for reading and replacing */
  index: number;
  /** readable name with '/' separators */
  name: string;
  directory: boolean;
  method: number;
  size: number;
  /** everything below is what a copy needs */
  nameBytes: Uint8Array;
  flags: number;
  versionMadeBy: number;
  versionNeeded: number;
  dosTime: number;
  dosDate: number;
  crc: number;
  internalAttributes: number;
  externalAttributes: number;
  extra: Uint8Array;
  localExtra: Uint8Array;
  comment: Uint8Array;
  /** packed contents, a view into the archive */
  packed: Uint8Array;
}

export interface ZipArchive {
  bytes: Uint8Array;
  entries: ZipEntry[];
  comment: Uint8Array;
}

export const SIG = { local: 0x04034b50, central: 0x02014b50, end: 0x06054b50 } as const;
export const FLAG = { encrypted: 1, descriptor: 8, strong: 0x40, utf8: 0x800, masked: 0x2000 } as const;
export const SIZE = { local: 30, central: 46, end: 22 } as const;
const EXTRA_ZIP64 = 0x0001;
const EXTRA_UNICODE_PATH = 0x7075;
const MAX16 = 0xffff;
const MAX32 = 0xffffffff;

export function readZip(bytes: Uint8Array): ZipArchive {
  if (bytes.length > ZIP.maxArchiveBytes) throw new ZipError('too-big');
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const end = findEnd(view);
  // It begins like a zip but has no list at the end: a download that was cut off.
  if (end < 0) throw new ZipError(bytes.length >= 4 && view.getUint32(0, true) === SIG.local ? 'corrupt' : 'not-zip');

  const count = view.getUint16(end + 10, true);
  const listSize = view.getUint32(end + 12, true);
  const listOffset = view.getUint32(end + 16, true);
  // A 64-bit list may stand next to this one; it only counts where a number here did not fit.
  if (count === MAX16 || listSize === MAX32 || listOffset === MAX32) throw new ZipError('zip64');
  if (view.getUint16(end + 4, true) !== 0 || view.getUint16(end + 6, true) !== 0 || view.getUint16(end + 8, true) !== count)
    throw new ZipError('multi-disk');
  if (count > ZIP.maxEntries) throw new ZipError('too-big');
  if (listOffset + listSize > end) throw new ZipError('corrupt', 'list outside the file');

  const entries: ZipEntry[] = [];
  const spans: [number, number][] = [];
  let total = 0;
  let at = listOffset;
  for (let index = 0; index < count; index++) {
    if (at + SIZE.central > end || view.getUint32(at, true) !== SIG.central) throw new ZipError('corrupt', 'list');
    const nameEnd = at + SIZE.central + view.getUint16(at + 28, true);
    const extraEnd = nameEnd + view.getUint16(at + 30, true);
    const next = extraEnd + view.getUint16(at + 32, true);
    if (next > end) throw new ZipError('corrupt', 'list');
    const flags = view.getUint16(at + 8, true);
    const method = view.getUint16(at + 10, true);
    const packedSize = view.getUint32(at + 20, true);
    const size = view.getUint32(at + 24, true);
    const local = view.getUint32(at + 42, true);
    if (packedSize === MAX32 || size === MAX32 || local === MAX32) throw new ZipError('zip64');
    if (view.getUint16(at + 34, true) !== 0) throw new ZipError('multi-disk');
    if (flags & (FLAG.encrypted | FLAG.strong | FLAG.masked)) throw new ZipError('encrypted');

    const nameBytes = bytes.subarray(at + SIZE.central, nameEnd);
    const extra = bytes.subarray(nameEnd, extraEnd);
    const name = readName(nameBytes, flags, extra);
    checkPath(name);

    total += size;
    if (size > ZIP.maxEntryBytes || total > ZIP.maxTotalBytes) throw new ZipError('too-big', name);
    if (size > ZIP.bombMinBytes && size > packedSize * ZIP.bombRatio) throw new ZipError('bomb', name);

    if (local + SIZE.local > listOffset || view.getUint32(local, true) !== SIG.local) throw new ZipError('corrupt', name);
    if (view.getUint16(local + 6, true) & FLAG.encrypted) throw new ZipError('encrypted');
    const localExtraStart = local + SIZE.local + view.getUint16(local + 26, true);
    const data = localExtraStart + view.getUint16(local + 28, true);
    if (data + packedSize > listOffset) throw new ZipError('corrupt', name);
    spans.push([local, data + packedSize]);

    entries.push({
      index,
      name,
      directory: name.endsWith('/'),
      method,
      size,
      nameBytes,
      flags,
      versionMadeBy: view.getUint16(at + 4, true),
      versionNeeded: view.getUint16(at + 6, true),
      dosTime: view.getUint16(at + 12, true),
      dosDate: view.getUint16(at + 14, true),
      crc: view.getUint32(at + 16, true),
      internalAttributes: view.getUint16(at + 36, true),
      externalAttributes: view.getUint32(at + 38, true),
      extra,
      localExtra: bytes.subarray(localExtraStart, data),
      comment: bytes.subarray(extraEnd, next),
      packed: bytes.subarray(data, data + packedSize),
    });
    at = next;
  }

  // Files that share bytes are how a small archive pretends to hold a huge amount.
  spans.sort((a, b) => a[0] - b[0]);
  for (let i = 1; i < spans.length; i++)
    if (spans[i]![0] < spans[i - 1]![1]) throw new ZipError('bomb', 'files overlap');

  const comment = bytes.subarray(end + SIZE.end, end + SIZE.end + view.getUint16(end + 20, true));
  return { bytes, entries, comment };
}

/** Contents of one file, checked against its size and checksum. */
export function readEntry(entry: ZipEntry): Uint8Array {
  let data: Uint8Array;
  if (entry.method === 0) {
    data = entry.packed;
  } else if (entry.method === 8) {
    try {
      // One spare byte: unpacking can never use more memory than the archive declared, and going over shows.
      data = inflateSync(entry.packed, { out: new Uint8Array(entry.size + 1) });
    } catch {
      throw new ZipError('bad-data', entry.name);
    }
  } else {
    throw new ZipError('method', entry.name);
  }
  if (data.length !== entry.size || crc32(data) !== entry.crc) throw new ZipError('bad-data', entry.name);
  return data;
}

/** The last end record whose comment reaches the end of the file, else the last one that fits. */
function findEnd(view: DataView): number {
  const last = view.byteLength - SIZE.end;
  let fallback = -1;
  for (let i = last; i >= Math.max(0, last - MAX16); i--) {
    if (view.getUint32(i, true) !== SIG.end) continue;
    const rest = view.getUint16(i + 20, true) - (last - i);
    if (rest === 0) return i;
    if (rest < 0 && fallback < 0) fallback = i;
  }
  return fallback;
}

/** UTF-8 when the archive says so, else the Unicode name field, else Shift-JIS (what osu! uses). */
function readName(nameBytes: Uint8Array, flags: number, extra: Uint8Array): string {
  let bytes = nameBytes;
  let encoding = flags & FLAG.utf8 ? 'utf-8' : 'shift_jis';
  if (encoding === 'shift_jis') {
    for (const field of extraFields(extra) ?? []) {
      if (field.id !== EXTRA_UNICODE_PATH || field.data.length < 5 || field.data[0] !== 1) continue;
      const crc = new DataView(field.data.buffer, field.data.byteOffset).getUint32(1, true);
      if (crc !== crc32(nameBytes)) continue;
      bytes = field.data.subarray(5);
      encoding = 'utf-8';
    }
  }
  return new TextDecoder(encoding, { ignoreBOM: true }).decode(bytes).replace(/\\/g, '/');
}

function checkPath(name: string): void {
  const tricky =
    name === '' || name.includes('\0') || name.startsWith('/') || /^[a-z]:\//i.test(name) || name.split('/').includes('..');
  if (tricky) throw new ZipError('bad-path', name);
}

interface ExtraField {
  id: number;
  data: Uint8Array;
  /** with its four header bytes */
  whole: Uint8Array;
}

/** null when the block is damaged */
export function extraFields(extra: Uint8Array): ExtraField[] | null {
  const view = new DataView(extra.buffer, extra.byteOffset, extra.byteLength);
  const fields: ExtraField[] = [];
  let at = 0;
  while (at + 4 <= extra.length) {
    const next = at + 4 + view.getUint16(at + 2, true);
    if (next > extra.length) return null;
    fields.push({ id: view.getUint16(at, true), data: extra.subarray(at + 4, next), whole: extra.subarray(at, next) });
    at = next;
  }
  return at === extra.length ? fields : null;
}

/** Extra fields without the 64-bit sizes: copies are always written with plain sizes. */
export function plainExtra(extra: Uint8Array): Uint8Array[] {
  return (extraFields(extra) ?? []).filter((f) => f.id !== EXTRA_ZIP64).map((f) => f.whole);
}
