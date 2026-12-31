import { describe, expect, it } from 'vitest';
import { random, sampleOsu, type SampleOptions, text, utf8 } from '../core/testing/fixtures';
import { type OsuDoc, xOfColumn } from '../core/osu';
import { openOsz, readEntry, writeZip } from '../core/zip';
import { SAVE } from '../data/config';
import { demoOsz } from './demo';
import { isRomanised, oneLine, romanised, type SongValues, stepOf, valuesOf } from './settings';
import { Song } from './song';
import { type Kept, packSpare, unpackSpare } from './store';

const NAME = (d: string): string => `Nobody - Made Up  not a comment (somebody else) [${d}].osu`;
const pack = (files: Record<string, string | Uint8Array>): Uint8Array =>
  writeZip(null, new Map(), Object.entries(files).map(([name, data]) => ({ name, data: typeof data === 'string' ? utf8(data) : data })));
const make = (charts: Record<string, SampleOptions>, change: (s: string) => string = s => s): Song =>
  new Song('x.osz', pack({
    ...Object.fromEntries(Object.entries(charts).map(([d, o]) => [NAME(d), change(sampleOsu({ difficulty: d, ...o }))])),
    'audio.mp3': 'not really sound', 'bg.jpg': 'nor a picture',
  }), 'k');
const utf16 = (s: string): Uint8Array => new Uint8Array(new Uint16Array([...`\ufeff${s}`].map(c => c.charCodeAt(0))).buffer);
const files = (bytes: Uint8Array): Record<string, string> =>
  Object.fromEntries(openOsz(bytes).zip.entries.map(e => [e.name, text(readEntry(e))]));
const docs = (bytes: Uint8Array): OsuDoc[] => openOsz(bytes).difficulties.map(d => d.doc!);
/** as if the page was closed and the record read back, also from the spare copy */
const reopen = (song: Song): Song => {
  const record: Kept = { format: SAVE.format, key: 'k', name: song.name, title: '', artist: '', size: 1, openedAt: 1, editedAt: 2, added: 0, removed: 0, at: null, ...song.keep() };
  return new Song(song.name, song.bytes, 'k', unpackSpare(packSpare(structuredClone(record)))!);
};

describe('values', () => {
  it('romanised as in lazer', () => {
    expect([isRomanised('A ~!'), isRomanised(''), isRomanised('é'), isRomanised('곡'), isRomanised('a\t')]).toEqual([true, true, false, false, false]);
    expect(romanised('곡 Abc é!')).toBe(' Abc !');
  });
  it('one line, whatever was pasted', () => {
    expect(oneLine('  a\r\nb\tc\u3000')).toBe('a b c');
    expect(oneLine('곡😀\ud83d')).toBe('곡😀');
  });
  it('the practice song has them too', () => {
    const song = new Song('demo.osz', demoOsz(), 'd');
    expect([song.settings(0)!.set('od', 9.1), song.info.set('tags', 'x'), song.setKeys(0, 6)]).toEqual([null, null, true]);
    song.copy(0, 'x');
    expect(docs(song.export()).map(d => [d.info.od, d.info.tags, d.chart.keys])).toEqual([[9.1, 'x', 6], [9.1, 'x', 6]]);
  });
  it('steps of HP and OD, also from between two of them', () => {
    expect([stepOf(8, 1), stepOf(8, -1), stepOf(8.25, 1), stepOf(8.25, -1), stepOf(10, 1), stepOf(0, -1), stepOf(0.3, -1), stepOf(0.7, 1)]).toEqual([8.1, 7.9, 8.3, 8.2, 10, 0, 0.2, 0.8]);
    let v = 0;
    for (let i = 1; i <= 100; i++) expect((v = stepOf(v, 1))).toBe(i / 10);
    for (let i = 99; i >= 0; i--) expect((v = stepOf(v, -1))).toBe(i / 10);
  });
});

describe('settings of a difficulty', () => {
  it('change their own line only, and can be reset', () => {
    const song = make({ A: {}, B: {} });
    const s = song.settings(0)!;
    expect(s.get('hp')).toEqual({ value: 8, original: 8, changed: false, mixed: false });
    const before = song.revision;
    expect([s.set('hp', 7.25), s.set('od', 9.1), s.set('name', ' 곡: [끝] ')]).toEqual([null, null, null]);
    expect(song.revision).toBeGreaterThan(before);
    expect(s.get('hp')).toEqual({ value: 7.3, original: 8, changed: true, mixed: false });
    expect(song.nameOf(0)).toBe('곡: [끝]');
    expect(song.summary()).toMatchObject([{ index: 0, name: '곡: [끝]', added: 0, removed: 0, notes: 6, changes: [
      { field: 'name', from: 'A', to: '곡: [끝]' }, { field: 'hp', from: 8, to: 7.3 }, { field: 'od', from: 8, to: 9.1 },
    ] }]);
    const was = files(song.bytes);
    const now = files(song.export());
    expect(now).toEqual({
      [NAME('곡 [끝]')]: was[NAME('A')]!.replace('Version:A', 'Version:곡: [끝]').replace('HPDrainRate:8', 'HPDrainRate:7.3').replace('OverallDifficulty:8', 'OverallDifficulty:9.1'),
      [NAME('B')]: was[NAME('B')], 'audio.mp3': was['audio.mp3'], 'bg.jpg': was['bg.jpg'],
    });
    for (const f of s.fields) s.reset(f);
    expect(song.changed).toBe(false);
    expect(song.export()).toBe(song.bytes);
  });
  it('a value that the file writes in another way is no change', () => {
    const song = make({ A: {} }, s => s.replace('HPDrainRate:8', 'HPDrainRate: 8.0'));
    const s = song.settings(0)!;
    s.set('hp', 9);
    s.set('hp', 8);
    expect(song.export()).toBe(song.bytes);
    s.set('od', 3);
    expect(Object.values(files(song.export()))[0]).toContain('HPDrainRate: 8.0\r\n');
  });
  it('refuses what lazer has no place for', () => {
    const s = make({ A: {}, B: {} }).settings(0)!;
    expect([s.set('hp', 10.1), s.set('hp', -0.1), s.set('od', NaN)]).toEqual(['range', 'range', 'range']);
    expect([s.set('name', '  '), s.set('name', 'b'), s.set('name', 'B?'), s.set('name', 'x'.repeat(5000))]).toEqual(['empty', 'taken', 'taken', 'too-long']);
    expect(s.set('name', 'a')).toBeNull(); // its own name in small letters
    expect(s.changes()).toHaveLength(1);
  });
  it('are there for view-only mania charts, not for other modes or files that cannot be written', () => {
    const song = make({ '3K': { keys: 3 }, half: { version: 128, objects: ['36,192,0.5,1,0'] }, old: { version: 4 }, std: { mode: 0 } });
    expect([0, 1, 2, 3].map(i => song.settings(i) !== null)).toEqual([true, true, true, false]);
    for (const i of [0, 1, 2]) song.settings(i)!.set('od', 1);
    expect(docs(song.export()).map(d => d.info.od)).toEqual([1, 1, 1, 8]);
    expect([0, 1, 2, 3].map(i => song.canSetKeys(i))).toEqual([false, false, false, false]);
    const wide = new Song('x', pack({ 'a.osu': utf16(sampleOsu()) }), 'k');
    expect(wide.settings(0)).toBeNull();
  });
  it('names can be passed on and swapped, but never held by two', () => {
    const song = make({ A: {}, B: {} });
    const [a, b] = [song.settings(0)!, song.settings(1)!];
    expect(a.set('name', 'C')).toBeNull();
    expect(b.set('name', 'A')).toBeNull();
    expect(a.reset('name')).toBe('taken');
    expect(a.set('name', 'A')).toBe('taken');
    expect(a.set('name', 'B')).toBeNull();
    const out = openOsz(song.export());
    expect(out.difficulties.map(d => [d.entry.name, d.doc!.info.difficulty])).toEqual([[NAME('B'), 'B'], [NAME('A'), 'A']]);
    expect(reopen(song).export()).toEqual(song.export());
  });
  it('names lazer takes for one, and the name it gives where none is written', () => {
    const song = make({ 'ΑΣ': {}, '100 µs': {}, x: {} }, s => s.replace('Version:x\r\n', ''));
    expect(['ας', '100 μs', 'NORMAL', 'normal?'].map(n => song.checkName(n))).toEqual(['taken', 'taken', 'taken', 'taken']);
    expect([song.nameOf(2), song.checkName('straße'), song.export() === song.bytes]).toEqual(['Normal', null, true]);
  });
  it('two of one name in the file are told of, stay as they are and can be told apart', () => {
    const song = new Song('x', pack({ '1.osu': sampleOsu(), '2.osu': sampleOsu({ objects: [] }) }), 'k');
    expect(song.sameNames).toEqual(['7K Test']);
    expect(song.settings(0)!.set('hp', 1)).toBeNull();
    expect(Object.keys(files(song.export()))).toEqual(['1.osu', '2.osu']);
    song.settings(1)!.set('name', 'other');
    expect(song.sameNames).toEqual([]);
    expect(song.settings(1)!.reset('name')).toBeNull();
    // files that did not have the name of osu! keep theirs
    song.settings(1)!.set('name', 'other');
    expect(Object.keys(files(song.export()))).toEqual(['1.osu', '2.osu']);
  });
  it('HP and OD move spinners to the lanes lazer gives them then', () => {
    const objects = Array.from({ length: 8 }, (_, i) => `256,192,${i * 1000},12,0,${i * 1000 + 500},0:0:0:0:`);
    const song = make({ A: { objects } });
    const chart = song.chart(0);
    const before = chart.view.fixed.map(f => f.col);
    song.settings(0)!.set('hp', 1);
    const now = chart.view.fixed.map(f => f.col);
    expect(now).not.toEqual(before);
    expect(new Song('x', song.export(), 'k').chart(0).view.fixed.map(f => f.col)).toEqual(now);
    expect(reopen(song).chart(0).view.fixed.map(f => f.col)).toEqual(now);
    song.settings(0)!.reset('hp');
    expect(chart.view.fixed.map(f => f.col)).toEqual(before);
    expect(song.canSetKeys(0)).toBe(false);
  });
});

describe('settings of the song', () => {
  const NEW: SongValues = { title: 'New: Title', titleUnicode: '새 곡 // 日本', artist: 'Some One', artistUnicode: '누군가', creator: 'me', source: '게임', tags: 'a b c', preview: 45_678 };
  it('go into every difficulty that can be changed, other modes and view-only ones too', () => {
    const song = new Song('x', pack({
      'a.osu': sampleOsu({ difficulty: 'A' }), 'std.osu': sampleOsu({ difficulty: 'std', mode: 0 }), 'old.osu': sampleOsu({ difficulty: 'old', version: 4 }),
      'wide.osu': utf16(sampleOsu({ difficulty: 'wide' })), 'bad.osu': 'osu file format v14\n[HitObjects]\n1,1,1e99,1,0\n', 'none.osu': sampleOsu({ difficulty: 'none' }).replace(/Tags:.*\r\n|TitleUnicode:.*\r\n/g, ''),
    }), 'k');
    expect(song.leftAlone.map(d => d.entry.name).sort()).toEqual(expect.arrayContaining(['wide.osu']));
    for (const f of song.info.fields) expect(song.info.set(f, NEW[f])).toBeNull();
    expect(song.info.changes()).toHaveLength(8);
    expect(song.summary()).toEqual([]);
    expect(song.changed).toBe(true);
    const { name: _, hp: _h, od: _o, ...A } = valuesOf(docs(song.export())[0]!);
    expect(A).toEqual(NEW);
    openOsz(song.export()).difficulties.forEach((d, i) => {
      const left = song.leftAlone.includes(song.difficulties[i]!);
      if (left) expect(d.doc?.original).toEqual(song.difficulties[i]!.doc?.original);
      else expect(valuesOf(d.doc!)).toMatchObject(NEW);
    });
    // names of files are left as they are
    expect(Object.keys(files(song.export()))).toEqual(Object.keys(files(song.bytes)));
    for (const f of song.info.fields) song.info.reset(f);
    expect(song.export()).toBe(song.bytes);
  });
  it('that the difficulties do not agree on', () => {
    const song = new Song('x', pack({ 'a.osu': sampleOsu(), 'b.osu': sampleOsu({ difficulty: 'B' }).replace('one two', 'three') }), 'k');
    expect(song.info.get('tags')).toEqual({ value: 'one two', original: 'one two', changed: false, mixed: true });
    expect(song.info.set('tags', 'one two')).toBeNull(); // now for both
    expect(song.info.get('tags').changed).toBe(true);
    const [a, b] = Object.values(files(song.export()));
    expect(a).toBe(files(song.bytes)['a.osu']);
    expect(b).toContain('Tags:one two\r\n');
    song.info.reset('tags');
    expect(song.export()).toBe(song.bytes);
  });
  it('refuses wrong ones, and takes empty ones', () => {
    const { info } = make({ A: {} });
    expect([info.set('title', '곡'), info.set('artist', 'é'), info.set('preview', -2), info.set('preview', 3e9)]).toEqual(['not-romanised', 'not-romanised', 'range', 'range']);
    expect(info.changes()).toEqual([]);
    expect([info.set('title', ''), info.set('tags', ''), info.set('preview', -1), info.set('artist', ' a\nb ')]).toEqual([null, null, null, null]);
    expect(info.get('artist').value).toBe('a b');
  });
  it('preview: the place a chart was left at, exact in files of old versions too', () => {
    const song = make({ A: {}, old: { version: 4 } });
    expect(song.place).toBeNull();
    song.settings(1);
    song.setKeys(0, 8);
    expect(song.place).toBeNull(); // no chart was opened yet
    const { view } = song.chart(0);
    view.resize(384, 600);
    const row = view.snap(8765.4).exact;
    view.jump(8765.4);
    expect(song.place).toEqual({ index: 0, time: Math.round(row) });
    view.rest(row + 7.4); // STOP HERE leaves the picture between two rows
    expect(song.place).toEqual({ index: 0, time: Math.round(row) });
    expect(reopen(song).place).toEqual({ index: 0, time: Math.round(row) });
    for (const ms of [8765, 0, 24, 22, -1]) {
      song.info.set('preview', ms);
      expect(docs(song.export()).map(d => d.info.previewTime)).toEqual([ms, ms]);
    }
    song.info.set('preview', 23); // would be written as -1 = none
    expect(docs(song.export()).map(d => d.info.previewTime)).toEqual([23, 22]);
  });
});

describe('names of files after the info of the song', () => {
  const N = 'Nobody - Made Up  not a comment (somebody else)';
  const OSB = '[Events]\r\nSprite,Foreground,Centre,"s.png",320,240\r\n';
  const names = (song: Song): string[] => Object.keys(files(song.export()));
  it('the storyboard goes along, or lazer would not find it any more', () => {
    const song = new Song('x', pack({ [NAME('A')]: sampleOsu({ difficulty: 'A' }), 'b.osu': sampleOsu({ difficulty: 'B' }), [`${N.toUpperCase()}.OSB`]: OSB, 'other.osb': 'x' }), 'k');
    song.info.set('tags', 'x');
    expect(names(song)).toEqual([NAME('A'), 'b.osu', `${N.toUpperCase()}.OSB`, 'other.osb']);
    song.info.set('title', 'Made: Up?');
    song.info.set('creator', '나');
    expect(names(song)).toEqual(['Nobody - Made Up (나) [A].osu', 'b.osu', 'Nobody - Made Up (나).osb', 'other.osb']);
    expect(files(song.export())['Nobody - Made Up (나).osb']).toBe(OSB);
    song.info.set('artist', '');
    song.info.set('creator', '');
    expect([names(song)[2], song.losesStoryboard]).toEqual(['audio.osb', false]);
    const again = new Song('x', song.export(), 'k');
    again.info.set('artist', 'Z');
    expect(names(again)[2]).toBe('Z - Made Up.osb');
    for (const f of song.info.fields) song.info.reset(f);
    expect(song.export()).toBe(song.bytes);
  });
  it('it is called after the first difficulty lazer reads', () => {
    const file = (title: string, more = {}): string => sampleOsu(more).replace('Title:Made Up // not a comment', `Title:${title}`);
    const set = (first: string | Uint8Array, board: string): Song => new Song('x', pack({ 'set/sub/0.osu': file('Zero'), 'set/1.osu': first, 'set/2.osu': file('Two', { difficulty: '2' }), [`set/${board}.osb`]: OSB }), 'k');
    const change = (song: Song): string[] => (song.info.set('title', 'New'), names(song).slice(3));
    expect(change(set(file('One'), 'Nobody - One (somebody else)'))).toEqual(['set/Nobody - New (somebody else).osb']);
    expect(change(set(file('One'), 'Nobody - Two (somebody else)'))).toEqual(['set/Nobody - Two (somebody else).osb']);
    // that one is left alone, so its title stays, also for lazer
    expect(change(set(utf16(file('One')), 'Nobody - One (somebody else)'))).toEqual(['set/Nobody - One (somebody else).osb']);
    // without its lines lazer has names of its own
    expect(change(set(file('One').replace(/(Title|Creator|Artist):.*\r\n/g, ''), 'Unknown - Unknown (Unknown Creator)'))).toEqual(['set/Unknown - New (Unknown Creator).osb']);
  });
  it('a storyboard whose new name is taken stays, and it is told of', () => {
    const song = new Song('x', pack({ 'a.osu': sampleOsu(), [`${N}.osb`]: OSB, 'nobody - new (somebody else).osb': 'x' }), 'k');
    expect(song.losesStoryboard).toBe(false);
    song.info.set('title', 'New');
    expect([song.losesStoryboard, names(song)]).toEqual([true, ['a.osu', `${N}.osb`, 'nobody - new (somebody else).osb']]);
  });
  it('a creator with an accent does not make the own export look damaged', () => {
    const song = make({ A: {} });
    song.info.set('creator', 'sömebody else');
    const again = new Song('x', song.export(), 'k');
    expect([again.set.renamed.size, again.export() === again.bytes, Object.keys(files(again.bytes))[0]]).toEqual([0, true, NAME('A').replace('some', 'söme')]);
  });
  it('another difficulty in the file that a new or renamed one needs makes room: lazer could not save it there', () => {
    const song = new Song('x', pack({ [NAME('Hard')]: sampleOsu({ difficulty: 'Another' }), [NAME('X')]: utf16(sampleOsu({ difficulty: 'Y' })), 'c.osu': sampleOsu({ difficulty: 'C' }) }), 'k');
    song.blank(0, 7, 'hard');
    expect(names(song)).toEqual([NAME('Another'), NAME('X'), 'c.osu', NAME('hard')]);
    song.settings(2)!.set('name', 'X'); // its own file name is not osu!'s: it stays
    const out = files(song.export());
    expect(Object.keys(out)).toEqual([NAME('Another'), NAME('Y'), 'c.osu', NAME('hard')]);
    expect([out[NAME('Another')], out['c.osu']]).toEqual([sampleOsu({ difficulty: 'Another' }), sampleOsu({ difficulty: 'X' })]);
    song.settings(2)!.reset('name');
    song.remove(SAVE.madeFrom);
    expect(song.export()).toBe(song.bytes);
  });
});

describe('key count of a difficulty', () => {
  it('tells what would go, is one step on the stack of the chart, and comes back', () => {
    const song = make({ A: {} });
    expect(song.keys(0)).toEqual({ value: 7, original: 7, changed: false, mixed: false });
    expect([4, 5, 6, 7, 10].map(k => song.notesLost(0, k))).toEqual([2, 1, 1, 0, 0]);
    expect([song.setKeys(0, 3), song.setKeys(0, 11), song.setKeys(0, 7), song.setKeys(0, 4.5)]).toEqual([false, false, false, false]);
    const { chart, view } = song.chart(0);
    view.resize(400, 700);
    chart.edit(g => g.add({ col: 0, time: 100, end: null }));
    expect(song.setKeys(0, 4)).toBe(true);
    expect([view.lanes, view.laneW, song.chart(0).playChart().lanes]).toEqual([4, 100, 4]);
    expect(song.summary()).toMatchObject([{ added: 1, removed: 2, notes: 5, changes: [{ field: 'keys', from: 7, to: 4 }] }]);
    const doc = docs(song.export())[0]!;
    expect(doc.chart.keys).toBe(4);
    for (const n of doc.chart.notes) expect(Number(text(doc.source.subarray(doc.lines[n.line!]!.start)).split(',')[0])).toBe(xOfColumn(n.col, 4));
    const again = reopen(song);
    expect(again.keys(0)).toMatchObject({ value: 4, original: 7 });
    expect(again.export()).toEqual(song.export());
    chart.undo();
    expect([song.keys(0).value, chart.notes.size]).toEqual([7, 7]);
    chart.undo();
    expect(song.export()).toBe(song.bytes);
  });
  it('back at the count of the file, also after a visit, the lines of the file are back', () => {
    const song = make({ A: {} });
    song.setKeys(0, 10);
    const again = reopen(song);
    expect(again.keys(0).value).toBe(10);
    again.setKeys(0, 7);
    expect(again.changed).toBe(false);
    expect(again.export()).toBe(again.bytes);
  });
  it('notes that went come back with their lanes, also over edits and after a visit, with their sounds', () => {
    const song = make({ A: {} });
    song.setKeys(0, 4);
    song.chart(0).chart.edit(g => g.add({ col: 1, time: 50, end: null }));
    const again = reopen(song);
    expect([again.setKeys(0, 6), again.notesOf(0).length, again.setKeys(0, 7), again.notesOf(0).length]).toEqual([true, 6, true, 7]);
    expect(again.summary()).toMatchObject([{ added: 1, removed: 0, changes: [] }]);
    again.chart(0).chart.edit(g => g.remove(again.notesOf(0)[0]!.id));
    expect(again.export()).toBe(again.bytes);
    // also one that was written in a lane the file does not have
    again.setKeys(0, 10);
    again.chart(0).chart.edit(g => g.add({ col: 9, time: 70, end: 90 }));
    again.setKeys(0, 7);
    expect(again.changed).toBe(false);
    const third = reopen(again);
    third.setKeys(0, 10);
    expect(third.notesOf(0).filter(n => n.col === 9)).toMatchObject([{ time: 70, end: 90, line: null }]);
  });
  it('works in every count, both ways', () => {
    const counts = [4, 5, 6, 7, 8, 9, 10];
    for (const from of counts) for (const to of counts) {
      const song = make({ A: { keys: from, objects: Array.from({ length: from }, (_, c) => `${xOfColumn(c, from)},192,${c},5,${c + 1},1:2:3:4:s${c}.wav`) } });
      const stay = Math.min(from, to);
      expect(song.notesLost(0, to)).toBe(from - stay);
      expect(song.setKeys(0, to)).toBe(from !== to);
      const [, tail] = Object.values(files(song.export()))[0]!.split('[HitObjects]\r\n');
      expect(tail).toBe(Array.from({ length: stay }, (_, c) => `${xOfColumn(c, to)},192,${c},5,${c + 1},1:2:3:4:s${c}.wav\r\n`).join(''));
    }
  });
});

describe('new difficulties', () => {
  it('a copy has everything as it is now', () => {
    const song = make({ A: {} });
    song.chart(0).chart.edit(g => g.add({ col: 1, time: 77, end: null }));
    song.settings(0)!.set('od', 3);
    song.info.set('tags', 'x');
    expect(song.suggestName(0, 'copy')).toBe('A (copy)');
    const i = song.copy(0, song.suggestName(0, 'copy'));
    expect(song.suggestName(0, 'copy')).toBe('A (copy) (1)');
    expect([i, song.isMade(i), song.isMade(0), song.difficulties.length]).toEqual([SAVE.madeFrom, true, false, 2]);
    expect(song.summary()[1]).toEqual({ index: i, name: 'A (copy)', made: true, added: 0, removed: 0, notes: 7, changes: [] });
    const out = files(song.export());
    expect(Object.keys(out)).toEqual([NAME('A'), 'audio.mp3', 'bg.jpg', NAME('A (copy)')]);
    expect(out[NAME('A (copy)')]).toBe(out[NAME('A')]!.replace('Version:A', 'Version:A (copy)').replace('BeatmapID:4321', 'BeatmapID:0'));
    // apart from now on
    song.chart(i).chart.edit(g => g.add({ col: 2, time: 99, end: null }));
    song.settings(i)!.set('name', '새것');
    song.setKeys(i, 9);
    expect(song.summary().map(s => [s.name, s.notes, s.changes.length])).toEqual([['A', 7, 1], ['새것', 8, 2]]);
    const again = reopen(song);
    expect(again.export()).toEqual(song.export());
    expect(again.isMade(i)).toBe(true);
    // the song's settings can still be taken back in the copy
    again.info.reset('tags');
    expect(files(again.export())[NAME('새것')]).toContain('Tags:one two\r\n');
  });
  it('a copy with another key count: the source stays, and what the copy lost comes back with its lanes', () => {
    const song = make({ A: {} });
    const i = song.copy(0, 'A 4K', 4);
    expect([song.keys(0).value, song.keys(i).value, song.notesOf(0).length, song.notesOf(i).length]).toEqual([7, 4, 6, 4]);
    expect(docs(song.export()).map(d => [d.chart.keys, d.chart.notes.length])).toEqual([[7, 6], [4, 4]]);
    const again = reopen(song);
    again.setKeys(i, 7);
    expect(again.notesOf(i).map(n => [n.col, n.time, n.end])).toEqual(song.notesOf(0).map(n => [n.col, n.time, n.end]));
    expect(song.chart(i).chart.undo()).toMatchObject({ keys: true, added: [{}, {}] });
  });
  it('one from a file that is left alone may say other things: the info of the song shows it, and can make them the same', () => {
    const song = new Song('x', pack({ 'a.osu': sampleOsu({ difficulty: 'A' }), 'w.osu': utf16(sampleOsu({ difficulty: 'W' }).replace('one two', 'three')) }), 'k');
    expect(song.info.get('tags')).toEqual({ value: 'one two', original: 'one two', changed: false, mixed: false });
    const i = song.blank(1, 7, 'New');
    expect(song.info.get('tags').mixed).toBe(true);
    expect(reopen(song).info.get('tags').mixed).toBe(true);
    song.info.set('tags', 'one two');
    expect(song.info.changes()).toHaveLength(1);
    expect(docs(song.export()).map(d => d.info.tags)).toEqual(['one two', 'three', 'one two']);
    song.remove(i); // and with it all that was not the same
    expect([song.info.changes(), song.export() === song.bytes]).toEqual([[], true]);
  });
  it('a blank one, of any mode, with the settings of now', () => {
    const song = make({ std: { mode: 0 } });
    expect([song.canBlank(0), song.canCopy(0), song.suggestName(0, 'blank', 4)]).toEqual([true, true, '4K']);
    const i = song.blank(0, 4, '4K');
    expect(song.suggestName(0, 'blank', 4)).toBe('4K (1)');
    expect(song.chart(i).editable).toBe(true);
    song.chart(i).chart.edit(g => g.add({ col: 3, time: 500, end: null }));
    song.settings(i)!.set('hp', 2);
    const j = song.blank(i, 10, '10K');
    const [, a, b] = docs(song.export());
    expect([a!.chart.keys, a!.chart.notes.length, a!.info.hp, a!.info.beatmapId, a!.info.beatmapSetId]).toEqual([4, 1, 2, 0, 987]);
    expect([b!.chart.keys, b!.chart.notes.length, b!.info.hp, b!.info.difficulty]).toEqual([10, 0, 2, '10K']);
    expect(song.difficulties.find(d => d.entry.index === j)!.audio?.name).toBe('audio.mp3');
    expect(song.difficulties.find(d => d.entry.index === j)!.background?.name).toBe('bg.jpg');
  });
  it('can be deleted again, and only they', () => {
    const song = make({ A: {} });
    const i = song.copy(0, 'x');
    song.chart(i).chart.edit(g => g.add({ col: 0, time: 1, end: null }));
    const before = song.revision;
    expect([song.remove(0), song.remove(i), song.remove(i)]).toEqual([false, true, false]);
    expect(song.revision).toBeGreaterThan(before);
    expect([song.changed, song.place, song.export() === song.bytes]).toEqual([false, null, true]);
    expect(song.checkName('x')).toBeNull();
  });
  it('one deleted between two does not touch the other', () => {
    const song = make({ A: {} });
    const [i, j] = [song.copy(0, 'x'), song.copy(0, 'y')];
    song.settings(j)!.set('od', 1);
    song.remove(i);
    const again = reopen(song);
    const k = again.copy(0, 'x');
    expect(k).not.toBe(j);
    expect(docs(again.export()).map(d => [d.info.difficulty, d.info.od])).toEqual([['A', 8], ['y', 1], ['x', 8]]);
  });
  it('names must be free, for lazer has one file for one name', () => {
    const song = make({ A: {} });
    expect([song.checkName(' a '), song.checkName('A:'), song.checkName(''), song.checkName('B')]).toEqual(['taken', 'taken', 'empty', null]);
    expect(() => song.copy(0, 'a')).toThrow(RangeError);
    expect(() => song.copy(0, '')).toThrow(RangeError);
    // a file in the way
    const other = new Song('x', pack({ 'set/a.osu': sampleOsu(), [`set/${NAME('B').toUpperCase()}`]: 'x', 'set/audio.mp3': '' }), 'k');
    other.copy(0, 'B');
    expect(openOsz(other.export()).zip.entries.at(-1)!.name).toMatch(/^set\/.*\[B\]( \(1\))?\.osu$/);
  });
  it('sources: old, fractional, UTF-16 and nothing at all', () => {
    const song = new Song('x', pack({
      'old.osu': sampleOsu({ difficulty: 'old', version: 4 }), 'half.osu': sampleOsu({ difficulty: 'half', version: 128, objects: ['36,192,0.5,1,0'] }), 'wide.osu': utf16(sampleOsu({ difficulty: 'wide' })),
    }), 'k');
    const at = (n: string): number => song.difficulties.find(d => d.doc!.info.difficulty === n)!.entry.index;
    expect(['old', 'half', 'wide'].map(n => [song.canCopy(at(n)), song.canBlank(at(n))])).toEqual([[true, true], [true, true], [false, true]]);
    for (const n of ['old', 'half', 'wide']) song.blank(at(n), 6, `${n} 6K`);
    song.copy(at('old'), 'old 2');
    song.copy(at('half'), 'half 2');
    const made = docs(song.export()).filter(d => /6K|2$/.test(d.info.difficulty));
    expect(made.map(d => [d.info.difficulty, d.chart.version, d.chart.notes.length, d.readOnly])).toEqual([
      ['old 6K', 14, 0, []], ['half 6K', 14, 0, []], ['wide 6K', 14, 0, []], ['old 2', 4, 6, ['old-version']], ['half 2', 128, 1, ['fractional-time']],
    ]);
    // a name that the file did not have
    expect(new Song('x', pack({ 'a.osu': sampleOsu().replace(/\[Metadata\][^[]*/, '') }), 'k').suggestName(0, 'copy')).toMatch(/\(copy\)$/);
  });
});

/** Everything at once against a model that knows only plain lists. */
describe('any order of edits, settings, undo, new difficulties, closing and exporting', () => {
  type Row = [col: number, time: number, end: number | null, sound: string];
  interface State { keys: number; notes: Row[]; /** gone with their lanes */ beyond: Row[] }
  interface Model { index: number; made: boolean; name: string; hp: number; od: number; now: State; undo: State[]; redo: State[] }
  const sorted = (rows: Row[]): Row[] => rows.slice().sort((a, b) => a[1] - b[1] || a[0] - b[0] || (a[2] ?? -1) - (b[2] ?? -1) || (a[3] < b[3] ? -1 : 1));
  /** read back without the parser of the app */
  const rowsOf = (file: string, keys: number): Row[] =>
    file.split('[HitObjects]\r\n')[1]!.split('\r\n').filter(Boolean).map(l => {
      const [x, , time, type, , extra] = l.split(',');
      const parts = extra!.split(':');
      const ln = (Number(type) & 128) !== 0;
      return [Math.min(keys - 1, Math.floor((Number(x) * keys) / 512)), Number(time), ln ? Number(parts[0]) : null, parts.at(-1)!];
    });
  const field = (file: string, key: string): string => file.split('\r\n').find(l => l.startsWith(`${key}:`))!.slice(key.length + 1).trim();

  const run = (seed: number): void => {
    const r = random(seed);
    const start = ['A', 'B'].map((name, index): Model => {
      const keys = 4 + r.int(7);
      const notes: Row[] = [];
      for (let time = 0; time < 1500; time += 100) for (let col = 0; col < keys; col++) if (r.chance(0.3)) notes.push([col, time, r.chance(0.2) ? time + 50 : null, r.chance(0.5) ? `s${col}.wav` : '']);
      return { index, made: false, name, hp: 8, od: 8, now: { keys, notes, beyond: [] }, undo: [], redo: [] };
    });
    const line = ([col, time, end, sound]: Row, keys: number): string => `${xOfColumn(col, keys)},192,${time},${end === null ? 1 : 128},0,${end === null ? '' : `${end}:`}0:0:0:0:${sound}`;
    let song = make(Object.fromEntries(start.map(m => [m.name, { keys: m.now.keys, objects: m.now.notes.map(n => line(n, m.now.keys)) }])));
    const original = files(song.bytes);
    let models = start;
    const info: Partial<SongValues> = {};
    const step = (m: Model, now: State): void => {
      m.undo.push(m.now);
      m.redo = [];
      m.now = now;
    };

    for (let i = 0; i < 40; i++) {
      const m = r.pick(models);
      const { chart } = song.chart(m.index);
      switch (r.int(11)) {
        case 0: case 1: { // some notes away, moved or new
          const gone = chart.notes.sorted.filter(() => r.chance(0.1));
          const added: Row = [r.int(m.now.keys), 2000 + i, r.chance(0.3) ? 3000 : null, ''];
          const left = m.now.notes.slice();
          for (const n of gone) left.splice(left.findIndex(o => o[0] === n.col && o[1] === n.time && o[2] === n.end), 1);
          chart.edit(g => {
            for (const n of gone) g.remove(n.id);
            g.add({ col: added[0], time: added[1], end: added[2] });
          });
          step(m, { ...m.now, notes: [...left, added] });
          break;
        }
        case 2: case 3: { // key count
          const keys = 4 + r.int(7);
          const all = [...m.now.notes, ...m.now.beyond];
          const stay = m.now.notes.filter(n => n[0] < keys);
          expect(song.notesLost(m.index, keys)).toBe(m.now.notes.length - stay.length);
          expect(song.setKeys(m.index, keys)).toBe(keys !== m.now.keys);
          if (keys === m.now.keys) break;
          // straight back over other key changes: these are undone
          let back = m.undo.length;
          let last = m.now;
          while (back > 0 && m.undo[back - 1]!.keys !== last.keys && m.undo[back - 1]!.keys !== keys) last = m.undo[--back]!;
          if (back > 0 && m.undo[back - 1]!.keys === keys && last.keys !== keys) {
            m.redo.push(m.now, ...m.undo.slice(back).reverse());
            m.now = m.undo[back - 1]!;
            m.undo.length = back - 1;
          } else step(m, { keys, notes: all.filter(n => n[0] < keys), beyond: all.filter(n => n[0] >= keys) });
          break;
        }
        case 4: case 5: {
          const redo = r.chance(0.4);
          const [from, to] = redo ? [m.redo, m.undo] : [m.undo, m.redo];
          expect((redo ? chart.redo() : chart.undo()) !== null).toBe(from.length > 0);
          if (from.length) {
            to.push(m.now);
            m.now = from.pop()!;
          }
          break;
        }
        case 6: {
          const f = r.pick(['hp', 'od'] as const);
          if (r.chance(0.3)) {
            song.settings(m.index)!.reset(f);
            m[f] = song.settings(m.index)!.get(f).original;
          } else expect(song.settings(m.index)!.set(f, (m[f] = r.int(101) / 10))).toBeNull();
          break;
        }
        case 7: {
          const name = r.pick(['A', 'B', 'C', '곡', 'd']);
          const free = models.every(o => o === m || o.name.toLowerCase() !== name.toLowerCase());
          expect(song.settings(m.index)!.set('name', name)).toBe(free ? null : 'taken');
          if (free) m.name = name;
          break;
        }
        case 8: {
          const value = r.pick(['', 'x', '새: 값']);
          song.info.set('tags', value);
          info.tags = value;
          if (r.chance(0.5)) song.info.set('preview', (info.preview = r.int(5000)));
          break;
        }
        case 9: {
          const made = models.filter(o => o.made);
          if (made.length > 2) {
            const away = r.pick(made);
            expect(song.remove(away.index)).toBe(true);
            models = models.filter(o => o !== away);
            break;
          }
          const copy = r.chance(0.5);
          const keys = 4 + r.int(7);
          const name = song.suggestName(m.index, copy ? 'copy' : 'blank', keys);
          const index = copy ? song.copy(m.index, name) : song.blank(m.index, keys, name);
          models = [...models, { ...m, index, made: true, name, now: { ...(copy ? m.now : { keys, notes: [] }), beyond: [] }, undo: [], redo: [] }];
          break;
        }
        default:
          song = reopen(song);
          for (const o of models) o.undo = o.redo = [];
          // each needs its own
          for (const o of models) [o.undo, o.redo] = [[], []];
      }

      if (!r.chance(0.3)) continue;
      const out = song.export();
      const read = openOsz(out).zip.entries.map(e => ({ name: e.name, file: text(readEntry(e)) }));
      expect(read.length).toBe(4 + models.filter(m => m.made).length);
      expect(new Set(read.map(e => e.name.toLowerCase())).size).toBe(read.length);
      const charts = [...read.slice(0, 2), ...read.slice(4)];
      models.forEach((m, k) => {
        const { name, file } = charts[k]!;
        expect(name).toBe(NAME(m.name));
        expect(sorted(rowsOf(file, m.now.keys))).toEqual(sorted(m.now.notes));
        expect([field(file, 'CircleSize'), field(file, 'HPDrainRate'), field(file, 'OverallDifficulty'), field(file, 'Version')]).toEqual([String(m.now.keys), String(m.hp), String(m.od), m.name]);
        expect([field(file, 'Tags'), field(file, 'PreviewTime')]).toEqual([info.tags ?? 'one two', String(info.preview ?? 1234)]);
        expect(field(file, 'BeatmapID')).toBe(m.made ? '0' : '4321');
      });
      expect(read.slice(2, 4).map(e => e.file)).toEqual([original['audio.mp3'], original['bg.jpg']]);
      expect(reopen(song).export()).toEqual(out);
    }
    // all taken back: the very file
    for (const m of models.filter(o => o.made)) song.remove(m.index);
    song = new Song(song.name, song.bytes, 'k', { ...song.keep(), charts: [], settings: [], info: {} });
    expect(song.export()).toBe(song.bytes);
  };
  it.each([0, 1, 2, 3])('batch %i', batch => {
    for (let i = 0; i < 20; i++) run(batch * 1000 + i);
  });
});
