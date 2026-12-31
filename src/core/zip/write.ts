import { deflateSync } from 'fflate';
import { ZIP } from '../numbers';
import { crc32 } from './crc32';
import { nameKey } from './names';
import { FLAG, plainExtra, SIG, SIZE, type ZipArchive, type ZipEntry, ZipError } from './read';

export interface ZipAddition {
  /** '/' separators; marked as UTF-8 when it is not ASCII */
  name: string;
  data: Uint8Array;
}

type Record = Omit<ZipEntry, 'index' | 'name' | 'directory'>;

const EMPTY = new Uint8Array(0);

/**
 * A new archive from an old one. Files that are not in `replace` keep their packed bytes, name bytes,
 * date and order. `rename` gives files a new name, written as UTF-8. With nothing to change, the original bytes come back.
 */
export function writeZip(
  archive: ZipArchive | null,
  replace: ReadonlyMap<number, Uint8Array> = new Map(),
  add: readonly ZipAddition[] = [],
  rename: ReadonlyMap<number, string> = new Map(),
): Uint8Array {
  const entries = archive?.entries ?? [];
  for (const index of [...replace.keys(), ...rename.keys()]) if (!entries[index]) throw new RangeError(`no file ${index}`);
  if (archive && replace.size === 0 && add.length === 0 && rename.size === 0) return archive.bytes;

  const records: Record[] = entries.map((entry) => {
    const data = replace.get(entry.index);
    const name = rename.get(entry.index);
    return {
      ...entry,
      ...(data && pack(data)),
      // a Unicode name field holds the checksum of the old name, so it says nothing any more
      ...(name !== undefined && { nameBytes: new TextEncoder().encode(name), flags: entry.flags | FLAG.utf8 }),
    };
  });
  const names = new Set(entries.map((e) => nameKey(rename.get(e.index) ?? e.name)));
  for (const { name, data } of add) {
    if (!/^[^\0-\x1f]+$/.test(name) || /[\\:]|^\/|\/$|(^|\/)\.\.(\/|$)/.test(name)) throw new ZipError('bad-path', name);
    if (names.has(nameKey(name))) throw new RangeError(`${name} exists`);
    names.add(nameKey(name));
    records.push({
      nameBytes: new TextEncoder().encode(name),
      flags: /[^\x20-\x7e]/.test(name) ? FLAG.utf8 : 0,
      versionMadeBy: 20,
      versionNeeded: 20,
      dosTime: 0,
      dosDate: ZIP.newFileDosDate,
      internalAttributes: 0,
      externalAttributes: 0,
      extra: EMPTY,
      localExtra: EMPTY,
      comment: EMPTY,
      ...pack(data),
    });
  }
  return assemble(records, archive?.comment ?? EMPTY);
}

function pack(data: Uint8Array): Pick<Record, 'method' | 'size' | 'crc' | 'packed'> {
  const deflated = deflateSync(data, { level: ZIP.deflateLevel });
  const smaller = deflated.length < data.length;
  return { method: smaller ? 8 : 0, size: data.length, crc: crc32(data), packed: smaller ? deflated : data };
}

function assemble(records: readonly Record[], comment: Uint8Array): Uint8Array {
  const extras = records.map((r) => ({ local: joined(plainExtra(r.localExtra)), central: joined(plainExtra(r.extra)) }));
  let localSize = 0;
  let listSize = 0;
  records.forEach((r, i) => {
    localSize += SIZE.local + r.nameBytes.length + extras[i]!.local.length + r.packed.length;
    listSize += SIZE.central + r.nameBytes.length + extras[i]!.central.length + r.comment.length;
  });
  const total = localSize + listSize + SIZE.end + comment.length;
  if (total > ZIP.maxArchiveBytes || records.length > ZIP.maxEntries) throw new ZipError('too-big');

  const out = new Uint8Array(total);
  const view = new DataView(out.buffer);
  const put = (bytes: Uint8Array, at: number): number => {
    out.set(bytes, at);
    return at + bytes.length;
  };
  // Version needed, flags, method, date, checksum, sizes, name and extra lengths: the same in both headers.
  const common = (r: Record, extra: Uint8Array, at: number): void => {
    view.setUint16(at, Math.max(r.versionNeeded, r.method === 0 ? 10 : 20), true);
    // Sizes are in the header itself, so no descriptor follows the data.
    view.setUint16(at + 2, r.flags & ~FLAG.descriptor, true);
    view.setUint16(at + 4, r.method, true);
    view.setUint16(at + 6, r.dosTime, true);
    view.setUint16(at + 8, r.dosDate, true);
    view.setUint32(at + 10, r.crc, true);
    view.setUint32(at + 14, r.packed.length, true);
    view.setUint32(at + 18, r.size, true);
    view.setUint16(at + 22, r.nameBytes.length, true);
    view.setUint16(at + 24, extra.length, true);
  };

  let at = 0;
  let list = localSize;
  records.forEach((r, i) => {
    const { local, central } = extras[i]!;
    view.setUint32(list, SIG.central, true);
    view.setUint16(list + 4, r.versionMadeBy, true);
    common(r, central, list + 6);
    view.setUint16(list + 32, r.comment.length, true);
    view.setUint16(list + 36, r.internalAttributes, true);
    view.setUint32(list + 38, r.externalAttributes, true);
    view.setUint32(list + 42, at, true);
    list = put(r.comment, put(central, put(r.nameBytes, list + SIZE.central)));

    view.setUint32(at, SIG.local, true);
    common(r, local, at + 4);
    at = put(r.packed, put(local, put(r.nameBytes, at + SIZE.local)));
  });
  view.setUint32(list, SIG.end, true);
  view.setUint16(list + 8, records.length, true);
  view.setUint16(list + 10, records.length, true);
  view.setUint32(list + 12, listSize, true);
  view.setUint32(list + 16, localSize, true);
  view.setUint16(list + 20, comment.length, true);
  put(comment, list + SIZE.end);
  return out;
}

function joined(parts: readonly Uint8Array[]): Uint8Array {
  if (parts.length === 0) return EMPTY;
  const out = new Uint8Array(parts.reduce((sum, p) => sum + p.length, 0));
  let at = 0;
  for (const part of parts) {
    out.set(part, at);
    at += part.length;
  }
  return out;
}
