import { readFileSync, mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { parseOsu, writeOsu, setFields } from '../../app/src/core/osu';
import { openOsz, exportOsz, readEntry } from '../../app/src/core/zip';
import { crc32 } from '../../app/src/core/zip/crc32';
import { sampleOsu, rawZip, utf8, type RawZipFile } from '../../app/src/core/testing/fixtures';
const OUT = process.argv[2]!;
rmSync(OUT, { recursive: true, force: true }); mkdirSync(OUT, { recursive: true });
// cp932 encoder from the decoder
const dec = new TextDecoder('shift_jis', { fatal: true });
const sj = new Map<string, number[]>();
for (let a = 0; a < 256; a++) { try { const s = dec.decode(Uint8Array.of(a)); if (s.length === 1) sj.set(s, [a]); } catch {} }
for (let a = 0x81; a <= 0xfc; a++) for (let b = 0x40; b <= 0xfc; b++) { try { const s = dec.decode(Uint8Array.of(a, b)); if (s.length === 1 && !sj.has(s)) sj.set(s, [a, b]); } catch {} }
const sjis = (t: string) => Uint8Array.from([...t].flatMap(c => { const v = sj.get(c); if (!v) throw new Error('no sjis ' + c); return v; }));
type Enc = 'utf8flag' | 'utf8raw' | 'sjis' | 'cp949raw';
const file = (name: string, data: Uint8Array, enc: Enc, extra: Partial<RawZipFile> = {}): RawZipFile => ({
  name: enc === 'sjis' ? sjis(name) : utf8(name), data, crc: crc32(data), flags: enc === 'utf8flag' ? 0x800 : 0, ...extra });
interface D { diff: string; bid?: number | null; sid?: number | null; mode?: number; keys?: number; title?: string; artist?: string; creator?: string; audio?: string; bg?: string }
function osu(d: D): Uint8Array {
  let t = sampleOsu({ difficulty: d.diff, mode: d.mode ?? 3, keys: d.keys ?? 7, audio: d.audio ?? 'audio.mp3', background: d.bg ?? 'bg.jpg' });
  t = d.bid === null ? t.replace(/BeatmapID:.*\r\n/, '') : t.replace(/BeatmapID:.*/, 'BeatmapID:' + (d.bid ?? 4321));
  t = d.sid === null ? t.replace(/BeatmapSetID:.*\r\n/, '') : t.replace(/BeatmapSetID:.*/, 'BeatmapSetID:' + (d.sid ?? 987));
  if (d.title) t = t.replace(/TitleUnicode:.*/, 'TitleUnicode:' + d.title);
  if (d.artist) t = t.replace(/ArtistUnicode:.*/, 'ArtistUnicode:' + d.artist);
  return utf8(t);
}
const blob = (n: number) => Uint8Array.from({ length: 300 }, (_, i) => (i * n) & 255);
const index: any[] = [];
/** move the first note 7 ms and add one: like a touch edit */
function edit(bytes: Uint8Array, which: (name: string) => boolean): { out: Uint8Array; names: string[]; entry: string } {
  const set = openOsz(bytes);
  const d = set.difficulties.find(x => x.doc && x.doc.readOnly.length === 0 && which(x.doc.info.difficulty))!;
  const notes = d.doc!.chart.notes.map(n => ({ ...n }));
  const rest = notes.slice(1);
  const moved = { ...notes[0]!, time: notes[0]!.time + 13 };
  const added = { ...notes[0]!, id: 999999, line: null, time: 2750, end: 3111, col: 3 } as any;
  const next = [moved, ...rest, added].sort((a, b) => a.time - b.time);
  const osuBytes = writeOsu(d.doc!, next);
  return { out: exportOsz(set, new Map([[d.entry.index, osuBytes]])), names: set.zip.entries.map(e => e.name), entry: d.entry.name };
}
function emit(id: string, orig: Uint8Array, note: string, which = (n: string) => n.startsWith('7K')) {
  let e; let error = null;
  try { e = edit(orig, which); } catch (x) { error = String(x); }
  writeFileSync(`${OUT}/${id}.orig.osz`, orig);
  if (e) writeFileSync(`${OUT}/${id}.edit.osz`, e.out);
  const s = openOsz(orig);
  const again = e ? openOsz(e.out) : null;
  index.push({ id, note, error, editedEntry: e?.entry, root: s.root, appNames: s.zip.entries.map(x => x.name),
    appDiffs: s.difficulties.map(d => ({ entry: d.entry.name, name: d.doc?.info.difficulty ?? null, error: d.error, audio: d.audio?.name ?? null, bg: d.background?.name ?? null, readOnly: d.doc?.readOnly })),
    editNotes: again?.difficulties.find(d => d.entry.name === e!.entry)?.doc?.chart.notes.map(n => [n.col, n.time, n.end]) });
  return e?.out;
}
const trio = (ids: [number | null, number | null, number | null], sid: number | null, x: Partial<D> = {}, names = ['7K Hard', '4K Easy', 'Std']) => [
  osu({ diff: names[0]!, bid: ids[0], sid, ...x }), osu({ diff: names[1]!, bid: ids[1], sid, keys: 4, ...x }), osu({ diff: names[2]!, bid: ids[2], sid, mode: 0, keys: 4, ...x })];
{ // A: Korean, UTF-8 flag
  const x = { title: '봄의 노래', artist: '가수 이름', audio: '노래 파일.mp3', bg: '배경.jpg' };
  const [a, b, c] = trio([4321, 4322, 4323], 987, x);
  const files = [file('아무개 - 봄의 노래 (매퍼) [7K 어려움].osu', a!, 'utf8flag'), file('아무개 - 봄의 노래 (매퍼) [4K].osu', b!, 'utf8flag'), file('아무개 - 봄의 노래 (매퍼) [std].osu', c!, 'utf8flag'), file('노래 파일.mp3', blob(3), 'utf8flag'), file('배경.jpg', blob(5), 'utf8flag')];
  const orig = rawZip(files);
  const e = emit('A-korean-utf8flag', orig, 'set 987, ids 4321-4323, Korean names with the UTF-8 flag');
  // second edit made from the first export
  const e2 = edit(e!, n => n.startsWith('7K')); writeFileSync(`${OUT}/A2.edit-again.osz`, e2.out);
  // own copy: ids cleared in every .osu with setFields
  const copy = (vals: [string, string], ed: Uint8Array) => { const s = openOsz(ed); const m = new Map<number, Uint8Array>(); for (const d of s.difficulties) m.set(d.entry.index, setFields(d.doc!.original, [{ section: 'Metadata', key: 'BeatmapID', value: vals[0] }, { section: 'Metadata', key: 'BeatmapSetID', value: vals[1] }])); return exportOsz(s, m); };
  writeFileSync(`${OUT}/A3.own-copy-0-m1.osz`, copy(['0', '-1'], e!));
  writeFileSync(`${OUT}/A3b.own-copy-unedited.osz`, copy(['0', '-1'], orig));
  // only the set id cleared, beatmap ids kept
  { const s = openOsz(e!); const m = new Map<number, Uint8Array>(); for (const d of s.difficulties) m.set(d.entry.index, setFields(d.doc!.original, [{ section: 'Metadata', key: 'BeatmapSetID', value: '-1' }])); writeFileSync(`${OUT}/A4.setid-only-m1.osz`, exportOsz(s, m)); }
  // ids cleared only in the edited (first) difficulty
  { const s = openOsz(e!); const d = s.difficulties[0]!; writeFileSync(`${OUT}/A5.first-diff-cleared.osz`, exportOsz(s, new Map([[d.entry.index, setFields(d.doc!.original, [{ section: 'Metadata', key: 'BeatmapID', value: '0' }, { section: 'Metadata', key: 'BeatmapSetID', value: '-1' }])]]))); }
  // same set with one more difficulty than the export has
  writeFileSync(`${OUT}/A6.installed-has-extra.osz`, rawZip([...files, file('extra.osu', osu({ diff: 'Extra 7K', bid: 4324, sid: 987, ...x }), 'utf8flag')]));
  // only bytes of a .osu differ, notes the same: a trailing comment line
  writeFileSync(`${OUT}/A7.comment-only.osz`, rawZip([file(('아무개 - 봄의 노래 (매퍼) [7K 어려움].osu'), utf8(new TextDecoder().decode(a!) + '// x\r\n'), 'utf8flag'), ...files.slice(1)]));
  // only the audio differs
  writeFileSync(`${OUT}/A8.audio-only.osz`, rawZip([...files.slice(0, 3), file('노래 파일.mp3', blob(9), 'utf8flag'), files[4]!]));
}
{ // B: Shift-JIS, no flag; ソ and 表 have 0x5c as second byte
  const x = { title: 'ソラの表', artist: '日本語', audio: 'ソング.mp3', bg: '予告表.jpg' };
  const [a, b, c] = trio([5321, 5322, 5323], 1987, x);
  emit('B-shiftjis', rawZip([file('日本語 - ソラの表 (作者) [7K ハード].osu', a!, 'sjis'), file('日本語 - ソラの表 (作者) [4K].osu', b!, 'sjis'), file('日本語 - ソラの表 (作者) [std].osu', c!, 'sjis'), file('ソング.mp3', blob(3), 'sjis'), file('予告表.jpg', blob(5), 'sjis')]), 'Shift-JIS names, no flag');
}
{ // C: one folder around everything
  const [a, b, c] = trio([6321, 6322, 6323], 2987);
  emit('C-one-folder', rawZip([file('묶음/a.osu', a!, 'utf8flag'), file('묶음/b.osu', b!, 'utf8flag'), file('묶음/c.osu', c!, 'utf8flag'), file('묶음/audio.mp3', blob(3), 'utf8flag'), file('묶음/bg.jpg', blob(5), 'utf8flag'), file('묶음/sb/효과.png', blob(7), 'utf8flag')]), 'everything in one folder');
}
{ // D: sub-folders, one .osu inside
  const [a, b, c] = trio([7321, 7322, 7323], 3987, { audio: 'music/노래.mp3', bg: 'img\\배경.jpg' });
  emit('D-subfolders', rawZip([file('a.osu', a!, 'utf8flag'), file('sub/b.osu', b!, 'utf8flag'), file('c.osu', c!, 'utf8flag'), file('music/노래.mp3', blob(3), 'utf8flag'), file('img/배경.jpg', blob(5), 'utf8flag'), file('hit/clap.wav', blob(7), 'utf8flag')]), 'sub-folders, b.osu inside sub/');
}
{ const [a, b, c] = trio([0, 0, 0], -1); emit('E-ids-0-m1', rawZip([file('a.osu', a!, 'sjis'), file('b.osu', b!, 'sjis'), file('c.osu', c!, 'sjis'), file('audio.mp3', blob(3), 'sjis')]), 'BeatmapID 0, BeatmapSetID -1 (never uploaded)'); }
{ const [a, b, c] = trio([null, null, null], null); emit('F-ids-missing', rawZip([file('a.osu', a!, 'sjis'), file('b.osu', b!, 'sjis'), file('c.osu', c!, 'sjis'), file('audio.mp3', blob(3), 'sjis')]), 'no ID lines at all'); }
{ const [a, b, c] = trio([0, 0, 0], 4987); emit('G-setid-only', rawZip([file('a.osu', a!, 'sjis'), file('b.osu', b!, 'sjis'), file('c.osu', c!, 'sjis'), file('audio.mp3', blob(3), 'sjis')]), 'BeatmapSetID 4987, BeatmapIDs 0'); }
{ const x = { audio: '노래.mp3', bg: '배경.jpg' }; const [a, b, c] = trio([8321, 8322, 8323], 5987, x); emit('H-korean-noflag', rawZip([file('가나다 [7K].osu', a!, 'utf8raw'), file('라마바 [4K].osu', b!, 'utf8raw'), file('c.osu', c!, 'utf8raw'), file('노래.mp3', blob(3), 'utf8raw'), file('배경.jpg', blob(5), 'utf8raw')]), 'UTF-8 name bytes without the flag'); }
{ const [a, b, c] = trio([9321, 9322, 9323], 6987); emit('I-deflated-descriptor', rawZip([file('a.osu', a!, 'sjis', { descriptor: true, method: 8, packed: new Uint8Array((await import('node:zlib')).deflateRawSync(a!)) }), file('b.osu', b!, 'sjis', { descriptor: true, method: 8, packed: new Uint8Array((await import('node:zlib')).deflateRawSync(b!)) }), file('c.osu', c!, 'sjis'), file('audio.mp3', blob(3), 'sjis')]), 'deflate with data descriptors'); }
{ // many difficulties
  const files = Array.from({ length: 12 }, (_, i) => file(`diff${i}.osu`, osu({ diff: `7K Lv.${i}`, bid: 10000 + i, sid: 7987 }), 'sjis'));
  emit('J-twelve-diffs', rawZip([...files, file('audio.mp3', blob(3), 'sjis')]), '12 difficulties, one edited', n => n === '7K Lv.5');
}
{ const [a, b] = trio([11321, 11322, 11323], 8987); emit('K-case-pair', rawZip([file('a.osu', a!, 'sjis'), file('b.osu', b!, 'sjis'), file('audio.mp3', blob(3), 'sjis'), file('Audio.MP3', blob(4), 'sjis')]), 'audio.mp3 and Audio.MP3'); }
{ const [a, b] = trio([12321, 12322, 12323], 9987); emit('L-dup-name', rawZip([file('a.osu', a!, 'sjis'), file('b.osu', b!, 'sjis'), file('audio.mp3', blob(3), 'sjis'), file('audio.mp3', blob(4), 'sjis')]), 'audio.mp3 twice'); }
{ const [a, b] = trio([13321, 13322, 13323], 10987); emit('M-backslash', rawZip([file('sb\\x.png', blob(8), 'sjis'), file('a.osu', a!, 'sjis'), file('b.osu', b!, 'sjis'), file('audio.mp3', blob(3), 'sjis')]), 'back-slash as separator'); }
{ const [a, b] = trio([14321, 14322, 14323], 11987); const u = utf8('노래.mp3'); const nm = Uint8Array.of(0x3f, 0x3f, 0x2e, 0x6d, 0x70, 0x33);
  const c = crc32(nm); const ex = Uint8Array.from([0x75, 0x70, (5 + u.length) & 255, 0, 1, c & 255, (c >>> 8) & 255, (c >>> 16) & 255, c >>> 24, ...u]);
  const a2 = osu({ diff: '7K Hard', bid: 14321, sid: 11987, audio: '노래.mp3' });
  emit('N-unicode-extra', rawZip([file('a.osu', a2, 'sjis'), file('b.osu', b!, 'sjis'), { name: nm, data: blob(3), crc: crc32(blob(3)), extra: ex, localExtra: ex }]), 'name in the Info-ZIP Unicode field (0x7075)'); }
{ // more made from the ones above
  const rd = (n: string) => new Uint8Array(readFileSync(`${OUT}/${n}`));
  writeFileSync(`${OUT}/E2.edit-again.osz`, edit(rd('E-ids-0-m1.edit.osz'), n => n.startsWith('7K')).out);
  // own copy whose .osu files also have new names
  const s = openOsz(rd('A3.own-copy-0-m1.osz'));
  writeFileSync(`${OUT}/A9.own-copy-renamed.osz`, rawZip(s.zip.entries.map(e => file(e.name.replace(/\.osu$/, ' copy.osu'), readEntry(e), 'utf8flag'))));
}
for (const f of process.argv.slice(3)) { // edit files that lazer exported
  const b = new Uint8Array(readFileSync(f)); const s = openOsz(b); const ext = f.slice(-3);
  console.log('LAZER', ext, 'names', JSON.stringify(s.zip.entries.map(e => [e.name, 'flags ' + e.flags, e.method])), JSON.stringify(s.difficulties.map(d => [d.doc?.info.difficulty, d.doc?.readOnly, 'audio', d.audio?.name ?? null, 'bg', d.background?.name ?? null])));
  writeFileSync(`${OUT}/P-${ext}.edit.osz`, edit(b, n => n.startsWith('7K')).out);
}
writeFileSync(`${OUT}/index.json`, JSON.stringify(index, null, 1));
for (const i of index) console.log(i.id, i.error ?? 'ok', JSON.stringify(i.appNames));
