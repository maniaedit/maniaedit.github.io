/** A set: one archive (.osz or .olz) with its difficulties and the files they point to. */
import { ZIP } from '../numbers';
import { sameBytes } from '../osu/lines';
import { type OsuDoc, parseOsu } from '../osu/parse';
import { fileNameOf, nameKey, storyboardNameOf } from './names';
import { readEntry, readZip, type ZipArchive, type ZipEntry, ZipError, type ZipErrorCode } from './read';
import { writeZip, type ZipAddition } from './write';

export interface Difficulty {
  /** `entry.index` is the key for exporting */
  entry: Pick<ZipEntry, 'index' | 'name'>;
  /** null when the file could not be read; `error` says why */
  doc: OsuDoc | null;
  error: ZipErrorCode | null;
  /** the files its own lines name; null when missing from the set */
  audio: ZipEntry | null;
  background: ZipEntry | null;
  /** lies in a folder, where lazer does not look for difficulties */
  nested: boolean;
}

export interface OszSet {
  zip: ZipArchive;
  /** folder that all files share, '' or ending in '/' */
  root: string;
  difficulties: Difficulty[];
  /** real names of files whose names an export of lazer has destroyed, by entry index; written on export */
  renamed: Map<number, string>;
  /** names that stand for more than one file, any letter case: lazer refuses such a set */
  clashes: string[];
}

const OPEN_BRACKET = 0x5b;

/** Throws a ZipError when the archive as a whole is refused. */
export function openOsz(bytes: Uint8Array): OszSet {
  const zip = readZip(bytes);
  const files = zip.entries.filter((e) => !e.directory && !isSystemFile(e.name));
  const root = sharedFolder(files.map((e) => e.name));
  const set: OszSet = { zip, root, difficulties: [], renamed: new Map(), clashes: [] };
  for (const entry of files) {
    if (!entry.name.toLowerCase().endsWith('.osu')) continue;
    let doc: OsuDoc | null = null;
    let error: ZipErrorCode | null = null;
    try {
      if (entry.size > ZIP.maxChartBytes) throw new ZipError('too-big');
      const read = parseOsu(readEntry(entry));
      // not one section: an empty or destroyed file, not a chart of another mode
      if (!read.lines.some((line) => read.source[line.start] === OPEN_BRACKET)) throw new ZipError('bad-data', entry.name);
      doc = read;
    } catch (e) {
      if (!(e instanceof ZipError)) throw e;
      error = e.code;
    }
    if (doc) {
      const name = fileNameOf(doc.info);
      if (entry.name !== root + name && isRemainsOf(entry.name, root + name)) set.renamed.set(entry.index, root + name);
    }
    const nested = entry.name.slice(root.length).includes('/');
    set.difficulties.push({ entry, doc, error, audio: null, background: null, nested });
  }
  for (const d of set.difficulties) {
    d.audio = findFile(set, d.doc?.info.audio ?? '') ?? repair(set, d.doc?.info.audio ?? '');
    d.background = findFile(set, d.doc?.info.background ?? '') ?? repair(set, d.doc?.info.background ?? '');
  }
  const storyboard = set.difficulties.find(isRead)?.doc;
  if (storyboard && !findStoryboard(set)) repair(set, storyboardNameOf(storyboard));
  const seen = new Set<string>();
  for (const entry of files) {
    const name = nameOf(set, entry);
    if (seen.has(nameKey(name))) set.clashes.push(name);
    seen.add(nameKey(name));
  }
  return set;
}

export const nameOf = (set: OszSet, entry: ZipEntry): string => set.renamed.get(entry.index) ?? entry.name;

/** Difficulties lazer reads. The first of them gives the whole set its name. */
const isRead = (d: Difficulty): boolean => d.doc !== null && !d.nested;

/** The storyboard of the whole set, and the difficulty it is called after. */
export function findStoryboard(set: OszSet): { entry: ZipEntry; doc: OsuDoc } | null {
  const doc = set.difficulties.find(isRead)?.doc;
  const entry = doc ? findFile(set, storyboardNameOf(doc)) : null;
  return doc && entry ? { entry, doc } : null;
}

/** What .NET makes of U+00A0 to U+00FF when it writes Shift-JIS. */
const PLAIN = '?!￠￡?\\|§¨ca≪￢-R￣°±23´μ¶・，1o≫????AAAAAAACEEEEIIIIDNOOOOO×OUUUUYTsaaaaaaaceeeeiiiidnooooo÷ouuuuyty';
const FIRST_PLAIN = 0xa0;

/**
 * "For compatibility" exports of lazer write names in Shift-JIS: what that does not know becomes "?" (Hangul), or for
 * accented letters a plain one, always one for one.
 */
function isRemainsOf(name: string, real: string): boolean {
  if (name.length !== real.length || nameKey(name) === nameKey(real)) return false;
  return [...Array(name.length).keys()].every((i) => {
    const [is, was] = [name[i]!, real[i]!];
    return nameKey(is) === nameKey(was) || (is === '?' && was > '\x7f') || is === PLAIN[was.charCodeAt(0) - FIRST_PLAIN];
  });
}

/** The one file whose destroyed name can have been this path. */
function repair(set: OszSet, path: string): ZipEntry | null {
  if (path === '') return null;
  const real = set.root + path;
  const [entry, second] = set.zip.entries.filter((e) => !e.directory && !set.renamed.has(e.index) && isRemainsOf(e.name, real));
  if (!entry || second) return null;
  set.renamed.set(entry.index, real);
  return entry;
}

/** Looks a file up by the path written in a .osu: from the top of the set, any letter case. */
export function findFile(set: OszSet, path: string): ZipEntry | null {
  if (path === '') return null;
  const full = nameKey(set.root + path);
  return set.zip.entries.find((e) => !e.directory && nameKey(nameOf(set, e)) === full) ?? null;
}

/**
 * The set with some .osu files changed or renamed, by entry index, and new ones added. Everything else is copied packed as it was.
 * Charts equal to what the archive holds are left alone, so an unedited set keeps all its bytes, unless it has names to
 * put right.
 */
export function exportOsz(set: OszSet, charts: ReadonlyMap<number, Uint8Array>, add: readonly ZipAddition[] = [], rename: ReadonlyMap<number, string> = new Map()): Uint8Array {
  const changed = new Map<number, Uint8Array>();
  for (const [index, bytes] of charts) {
    const difficulty = set.difficulties.find((d) => d.entry.index === index);
    if (!difficulty?.doc) throw new RangeError(`no chart ${index}`);
    if (!sameBytes(difficulty.doc.original, bytes)) changed.set(index, bytes);
  }
  return writeZip(set.zip, changed, add, new Map([...set.renamed, ...rename]));
}

function isSystemFile(name: string): boolean {
  return name.startsWith('__MACOSX') || /(^|\/)(\.DS_Store|Thumbs\.db)$/i.test(name);
}

function sharedFolder(names: readonly string[]): string {
  let shared = names[0] ?? '';
  for (const name of names) while (!name.startsWith(shared)) shared = shared.slice(0, -1);
  // Only a prefix that is itself a whole folder counts, as in lazer.
  return shared.endsWith('/') ? shared : '';
}
