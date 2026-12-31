import { deflateSync } from 'fflate';
import { describe, expect, it } from 'vitest';
import { random, type RawZipFile, rawZip, sampleOsu, text, utf8 } from '../testing/fixtures';
import { ChartEditor } from '../testing/editor';
import { crc32 } from './crc32';
import { nameKey } from './names';
import { exportOsz, findFile, openOsz } from './osz';
import { readEntry, readZip, ZipError, type ZipErrorCode } from './read';
import { writeZip } from './write';

const file = (name: string | Uint8Array, data: string | Uint8Array, more: Partial<RawZipFile> = {}): RawZipFile => {
  const bytes = typeof data === 'string' ? utf8(data) : data;
  return { name: typeof name === 'string' ? utf8(name) : name, data: bytes, crc: crc32(bytes), ...more };
};
const deflated = (name: string | Uint8Array, data: string | Uint8Array, more: Partial<RawZipFile> = {}): RawZipFile => {
  const f = file(name, data, more);
  return { ...f, method: 8, packed: deflateSync(f.data) };
};
const UTF8 = { flags: 0x800 };
const codeOf = (run: () => unknown): ZipErrorCode | 'no error' => {
  try {
    run();
  } catch (e) {
    if (e instanceof ZipError) return e.code;
    throw e;
  }
  return 'no error';
};

/** 曲ソ.mp3 in Shift-JIS; the second byte of ソ is a backslash */
const SJIS = Uint8Array.of(0x8b, 0xc8, 0x83, 0x5c, 0x2e, 0x6d, 0x70, 0x33);
const AUDIO = Uint8Array.from({ length: 5000 }, (_, i) => (i * i) >> 3);

describe('reading', () => {
  it('knows the checksum', () => {
    expect(crc32(utf8('123456789'))).toBe(0xcbf43926);
  });

  it('reads stored and deflated files, with and without descriptors, and an end comment', () => {
    const files = [file('a', 'one'), deflated('b', AUDIO), file('c', AUDIO, { descriptor: true }), deflated('d', 'four', { descriptor: true }), file('e/', '')];
    const zip = readZip(rawZip(files, utf8('PK\x05\x06 in a comment')));
    expect(zip.entries.map((e) => [e.name, e.directory])).toEqual([['a', false], ['b', false], ['c', false], ['d', false], ['e/', true]]);
    zip.entries.forEach((e, i) => expect(readEntry(e)).toEqual(files[i]!.data));
    expect(readZip(rawZip([])).entries).toEqual([]);
  });

  it('decodes names: UTF-8 flag, Unicode field, Shift-JIS', () => {
    const path = utf8('곡.mp3');
    const field = (crc: number): Uint8Array => {
      const out = new Uint8Array(9 + path.length);
      const view = new DataView(out.buffer);
      view.setUint16(0, 0x7075, true);
      view.setUint16(2, 5 + path.length, true);
      out[4] = 1;
      view.setUint32(5, crc, true);
      out.set(path, 9);
      return out;
    };
    const zip = readZip(rawZip([
      file(path, '', { flags: 0x800 }),
      file(SJIS, '', { extra: field(crc32(SJIS)) }),
      file(SJIS, '', { extra: field(1) }),
      file('sb\\pic.png', ''),
    ]));
    expect(zip.entries.map((e) => e.name)).toEqual(['곡.mp3', '곡.mp3', '曲ソ.mp3', 'sb/pic.png']);
  });

  const good = rawZip([file('a.osu', 'x'), file('b', 'y')]);
  const patched = (at: number, ...values: number[]): Uint8Array => {
    const out = good.slice();
    out.set(values, at < 0 ? out.length + at : at);
    return out;
  };
  const locator = Uint8Array.of(...good.slice(0, -22), 0x50, 0x4b, 6, 7, ...new Uint8Array(16), ...good.slice(-22));
  const list = good.length - 22 - 46 - 1 - 46 - 5;
  it.each<[string, ZipErrorCode | 'no error', () => Uint8Array]>([
    ['the base of these cases', 'no error', () => good],
    ['nothing', 'not-zip', () => new Uint8Array(0)],
    ['text', 'not-zip', () => utf8('osu file format v14'.repeat(9))],
    ['a cut download', 'corrupt', () => good.slice(0, -30)],
    ['a download that lacks one byte', 'corrupt', () => good.slice(0, -1)],
    ['another kind of file', 'not-zip', () => utf8(`<!doctype html>${'x'.repeat(200)}`)],
    ['a zip64 count', 'zip64', () => patched(-14, 0xff, 0xff, 0xff, 0xff)],
    ['a zip64 size', 'zip64', () => patched(list + 20, 0xff, 0xff, 0xff, 0xff)],
    ['several disks', 'multi-disk', () => patched(-18, 1)],
    ['an encrypted file', 'encrypted', () => rawZip([file('a', 'x', { flags: 1 })])],
    ['a list outside the file', 'corrupt', () => patched(-10, 0xff, 0xff)],
    ['a wrong count', 'corrupt', () => patched(-14, 3, 0, 3, 0)],
    ['a broken list', 'corrupt', () => patched(list, 0)],
    ['a file header that is not there', 'corrupt', () => patched(list + 42, 3)],
    ['data that runs into the list', 'corrupt', () => patched(list + 20, 0xff, 0xff)],
    ['a path upwards', 'bad-path', () => rawZip([file('../x', 'x')])],
    ['a hidden path upwards', 'bad-path', () => rawZip([file('a\\..\\..\\x', 'x')])],
    ['a path from the root', 'bad-path', () => rawZip([file('/etc/x', 'x')])],
    ['a drive', 'bad-path', () => rawZip([file('C:\\x', 'x')])],
    ['a zero in the name', 'bad-path', () => rawZip([file('a\0.osu', 'x')])],
    ['no name', 'bad-path', () => rawZip([file('', 'x')])],
    ['a huge claim', 'too-big', () => rawZip([deflated('a', 'x', { claimedSize: 500 * 2 ** 20 })])],
    ['a huge total', 'too-big', () => rawZip(Array.from({ length: 70 }, (_, n) => deflated(`${n}`, 'x', { claimedSize: 15 * 2 ** 20 })))],
    ['a bomb', 'bomb', () => rawZip([deflated('a', new Uint8Array(17 * 2 ** 20))])],
    ['files sharing bytes', 'bomb', () => rawZip([file('a', 'xyz'), file('b', 'xyz', { shareWith: 0 })])],
    ['too many files', 'too-big', () => rawZip(Array.from({ length: 10001 }, (_, i) => file(`${i}`, '')))],
  ])('refuses %s: %s', (_, code, make) => {
    const bytes = make();
    expect(codeOf(() => readZip(bytes))).toBe(code);
  });

  it('opens a small archive that also carries a 64-bit list, and writes it without', () => {
    const zip = readZip(locator);
    expect(zip.entries.map((e) => e.name)).toEqual(['a.osu', 'b']);
    const out = writeZip(zip, new Map([[1, utf8('z')]]));
    expect(out.length).toBe(good.length);
    expect(readZip(out).entries.map((e) => text(readEntry(e)))).toEqual(['x', 'z']);
  });

  it('opens names that only look like a drive', () => {
    expect(readZip(rawZip([file('a: b.osu', 'x')])).entries[0]!.name).toBe('a: b.osu');
  });

  it('an empty or destroyed .osu is damaged, not a chart of another mode', () => {
    const set = openOsz(rawZip([file('a.osu', ''), file('b.osu', new Uint8Array(300)), file('c.osu', 'osu file format v14\r\n'), file('d.osu', sampleOsu())]));
    expect(set.difficulties.map((d) => [d.doc !== null, d.error])).toEqual([[false, 'bad-data'], [false, 'bad-data'], [false, 'bad-data'], [true, null]]);
    expect(exportOsz(set, new Map())).toBe(set.zip.bytes);
  });

  it('checks a file when it is read', () => {
    const read = (f: RawZipFile): string => codeOf(() => readEntry(readZip(rawZip([f])).entries[0]!));
    expect(read(file('a', 'abc', { crc: 1 }))).toBe('bad-data');
    expect(read(deflated('a', AUDIO, { claimedSize: 10 }))).toBe('bad-data');
    expect(read(deflated('a', AUDIO, { claimedSize: 9000 }))).toBe('bad-data');
    expect(read(file('a', 'not deflate', { method: 8 }))).toBe('bad-data');
    expect(read(file('a', 'abc', { method: 14 }))).toBe('method');
  });

  it('never fails in another way on damaged archives', () => {
    const r = random(7);
    const bytes = rawZip([deflated('a.osu', sampleOsu()), file(SJIS, AUDIO.slice(0, 300), { descriptor: true })], utf8('hi'));
    for (let i = 0; i < 3000; i++) {
      const broken = r.chance(0.2) ? bytes.slice(0, r.int(bytes.length)) : bytes.slice();
      for (let k = 0; k <= r.int(4); k++) {
        // mostly the headers near the end
        const at = r.chance(0.7) ? broken.length - 1 - r.int(200) : r.int(broken.length);
        if (at >= 0) broken[at] = r.int(256);
      }
      try {
        const set = openOsz(broken);
        for (const entry of set.zip.entries) codeOf(() => readEntry(entry));
        writeZip(set.zip, new Map([[0, AUDIO]]));
      } catch (e) {
        if (!(e instanceof ZipError) && !(e instanceof RangeError && /^no file/.test(e.message))) throw e;
      }
    }
  });
});

describe('writing', () => {
  const unicode = Uint8Array.of(0x75, 0x70, 1, 0, 9);
  const zip64Field = Uint8Array.of(1, 0, 2, 0, 0, 0);
  const files = [
    deflated('one.osu', sampleOsu(), { descriptor: true }),
    file(SJIS, AUDIO, { extra: Uint8Array.of(...unicode, ...zip64Field), localExtra: unicode }),
    deflated('배경.jpg', AUDIO, { flags: 0x800 }),
    file('odd', 'raw', { method: 14 }),
    file('dir/', ''),
  ];

  it('gives back the same bytes when nothing changes', () => {
    const bytes = rawZip(files);
    expect(writeZip(readZip(bytes))).toBe(bytes);
  });

  it('copies the other files packed, with their name bytes, order and date', () => {
    const before = readZip(rawZip(files, utf8('note')));
    const after = readZip(writeZip(before, new Map([[0, utf8('changed')]])));
    expect(text(readEntry(after.entries[0]!))).toBe('changed');
    expect(after.entries[0]!.name).toBe('one.osu');
    expect(text(after.comment)).toBe('note');
    for (let i = 1; i < files.length; i++) {
      const { extra, flags, ...a } = after.entries[i]!;
      const { extra: _, flags: flagsBefore, ...b } = before.entries[i]!;
      expect({ ...a, flags }).toEqual({ ...b, flags: flagsBefore & ~8 });
      expect(extra).toEqual(i === 1 ? unicode : new Uint8Array(0));
    }
  });

  it('adds files with plain names only', () => {
    const zip = readZip(writeZip(null, new Map(), [{ name: 'New (7K).osu', data: utf8('x') }, { name: 'a/b.mp3', data: AUDIO }, { name: '곡 [日本].osu', data: utf8('y') }]));
    expect(zip.entries.map((e) => [e.name, readEntry(e).length, e.flags])).toEqual([['New (7K).osu', 1, 0], ['a/b.mp3', 5000, 0], ['곡 [日本].osu', 1, 0x800]]);
    for (const name of ['a\n.osu', '../x', '/x', 'a\\b', '', 'dir/']) expect(codeOf(() => writeZip(null, new Map(), [{ name, data: AUDIO }]))).toBe('bad-path');
    expect(() => writeZip(zip, new Map(), [{ name: 'A/B.mp3', data: AUDIO }])).toThrow(RangeError);
    expect(() => writeZip(zip, new Map([[5, AUDIO]]))).toThrow(RangeError);
  });
});

describe('sets', () => {
  const chart = (difficulty: string, more = {}): string => sampleOsu({ difficulty, ...more });

  it('opens every difficulty with its own audio and background', () => {
    const set = openOsz(rawZip([
      deflated('a [1].osu', chart('1', { audio: 'SONG.mp3', background: 'BG.JPG' })),
      file('a [2].OSU', chart('2', { audio: '曲ソ.mp3', background: 'missing.png' })),
      file('a [3].osu', chart('3', { mode: 0, audio: 'sound\\b.ogg', background: 'bg.jpg' })),
      file('song.mp3', AUDIO),
      file(SJIS, AUDIO),
      file('bg.jpg', ''),
      file('Sound/B.ogg', ''),
      file('broken.osu', 'x', { crc: 5 }),
      file('__MACOSX/._a.osu', 'x'),
    ]));
    expect(set.difficulties.map((d) => [d.doc?.info.difficulty, d.audio?.name, d.background?.name, d.error])).toEqual([
      ['1', 'song.mp3', 'bg.jpg', null],
      ['2', '曲ソ.mp3', undefined, null],
      ['3', 'Sound/B.ogg', 'bg.jpg', null],
      [undefined, undefined, undefined, 'bad-data'],
    ]);
    expect(set.difficulties[2]!.doc!.readOnly).toEqual(['not-mania']);
  });

  // Names as lazer 2026.1204.0 wrote them in a "For compatibility" export: Hangul to "?", "é ü ñ Å" to "e u n A".
  describe('names destroyed by an export of lazer', () => {
    const named = (difficulty: string, audio: string, more = {}): string =>
      chart(difficulty, { audio, ...more }).replace('Artist:Nobody', 'Artist:가수').replace('Title:Made Up // not a comment', 'Title:노래 "하나"');

    it('come back on export, and everything else stays', () => {
      const bytes = rawZip([
        deflated('?? - ?? ?? (somebody else) [7K ??].osu', named('7K 쉬움', '노래 파일.mp3', { background: 'é ü ñ Å.jpg' })),
        deflated('?? - ?? ?? (somebody else) [7K ???].osu', named('7K 어려움', '노래 파일.mp3')),
        file('?? ??.mp3', AUDIO), file('e u n A.jpg', 'pic'), file('??.wav', 'other'),
      ]);
      const set = openOsz(bytes);
      expect(set.difficulties.map((d) => [d.audio?.index, d.background?.index])).toEqual([[2, 3], [2, undefined]]);
      const out = openOsz(exportOsz(set, new Map()));
      expect(out.zip.entries.map((e) => e.name)).toEqual([
        '가수 - 노래 하나 (somebody else) [7K 쉬움].osu', '가수 - 노래 하나 (somebody else) [7K 어려움].osu', '노래 파일.mp3', 'é ü ñ Å.jpg', '??.wav',
      ]);
      expect(out.zip.entries.map((e) => [...e.packed])).toEqual(set.zip.entries.map((e) => [...e.packed]));
      expect(out.renamed.size).toBe(0);
      expect(exportOsz(out, new Map())).toBe(out.zip.bytes);
    });
    it('are only such that this export can have made: another name with the same number of letters is no ruin', () => {
      const by = (creator: string): string => chart('1').replace('Creator:somebody else', `Creator:${creator}`);
      const renamed = (name: string, creator: string): number => openOsz(rawZip([file(`Nobody - Made Up  not a comment (${name}) [1].osu`, by(creator))])).renamed.size;
      expect([renamed('some body', 'söme body'), renamed('S?ME body', 'söme body')]).toEqual([1, 1]);
      expect([renamed('same body', 'söme body'), renamed('sOme body', 'söme body'), renamed('a', 'ō')]).toEqual([0, 0, 0]);
    });
    it('are left alone where two files could be meant', () => {
      const set = openOsz(rawZip([file('a.osu', named('1', '노래 파일.mp3')), file('?? ??.mp3', AUDIO), file('?? ?2.mp3', AUDIO), file('?? ???.mp3', AUDIO), file('?? ??.MP3', AUDIO)]));
      expect([set.difficulties[0]!.audio, set.renamed.size]).toEqual([null, 0]);
    });
  });

  it('compares names as lazer does: other letters of one sign too, but no sign outside of ASCII with one in it', () => {
    const one = [['µ', 'μ', 'Μ'], ['σ', 'ς', 'Σ'], ['β', 'ϐ', 'Β'], ['ẛ', 'ṡ', 'Ṡ'], ['é', 'É'], ['ａ', 'Ａ'], ['𐐨', '𐐀']];
    for (const signs of one) expect(new Set(signs.map(nameKey)).size, signs.join()).toBe(1);
    for (const [a, b] of [['ſ', 's'], ['ı', 'i'], ['İ', 'i'], ['\u212a', 'k'], ['ß', 'ss'], ['ß', 'ẞ'], ['가', '각'], ['é', 'e']] as const) expect(nameKey(a), a + b).not.toBe(nameKey(b));
    const set = openOsz(rawZip([file('µ.osu', chart('1'), UTF8), file('μ.osu', chart('2'), UTF8), file('ΑΣ.mp3', AUDIO, UTF8)]));
    expect(set.clashes).toEqual(['μ.osu']);
    expect(findFile(set, 'ας.MP3')?.index).toBe(2);
    expect(() => writeZip(set.zip, new Map(), [{ name: 'Μ.osu', data: AUDIO }])).toThrow(RangeError);
  });

  it('knows names that lazer refuses, and folders it does not look into', () => {
    const set = openOsz(rawZip([file('a.osu', chart('1')), file('sub/b.osu', chart('2')), file('Audio.mp3', AUDIO), file('audio.MP3', AUDIO)]));
    expect(set.clashes).toEqual(['audio.MP3']);
    expect(set.difficulties.map((d) => d.nested)).toEqual([false, true]);
    const folder = openOsz(rawZip([file('Set/a.osu', chart('1')), file('Set/x.mp3', AUDIO)]));
    expect([folder.clashes, folder.difficulties[0]!.nested]).toEqual([[], false]);
  });

  it('looks inside the one folder that holds everything', () => {
    const set = openOsz(rawZip([file('Set 1/a.osu', chart('1')), file('Set 1/AUDIO.mp3', AUDIO), file('.DS_Store', '')]));
    expect(set.root).toBe('Set 1/');
    expect(set.difficulties[0]!.audio?.name).toBe('Set 1/AUDIO.mp3');
    expect(findFile(set, '')).toBeNull();
  });

  it('exports one edited difficulty and leaves the rest as it was', () => {
    const files = [deflated('a.osu', chart('A')), deflated('b.osu', chart('B'), { descriptor: true }), file(SJIS, AUDIO)];
    const bytes = rawZip(files);
    const set = openOsz(bytes);
    const editor = new ChartEditor(set.difficulties[1]!.doc!);
    expect(exportOsz(set, new Map([[1, editor.bytes().slice()]]))).toBe(bytes);
    editor.apply({ add: [{ col: 3, time: 5000 }] });
    const out = openOsz(exportOsz(set, new Map([[1, editor.bytes()]])));
    expect(out.zip.entries.map((e) => e.nameBytes)).toEqual(files.map((f) => f.name));
    expect(out.zip.entries[0]!.packed).toEqual(files[0]!.packed);
    expect(readEntry(out.zip.entries[2]!)).toEqual(AUDIO);
    // only the new note differs: IDs, names and everything else are the author's
    expect(text(out.difficulties[1]!.doc!.original)).toBe(`${chart('B')}256,192,5000,1,0,0:0:0:0:\r\n`);
    expect(() => exportOsz(set, new Map([[2, AUDIO]]))).toThrow(RangeError);
  });
});
