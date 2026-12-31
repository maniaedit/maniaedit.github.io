import { describe, expect, it } from 'vitest';
import { sampleOsu, utf8 } from '../core/testing/fixtures';
import { openOsz, readEntry, writeZip } from '../core/zip';
import { type ChartDoc, SnapGrid } from '../core/time';
import { DEMO } from '../data/config';
import { demoOsz } from './demo';
import { bpmRange, clockText, countChanges, exportName, marksOf, measureCounter } from './notes';
import { Song } from './song';

const osz = (): Uint8Array =>
  writeZip(null, new Map(), [
    { name: 'a.osu', data: utf8(sampleOsu({ difficulty: 'A' })) },
    { name: 'b.osu', data: utf8(sampleOsu({ difficulty: 'B' })) },
    { name: 'audio.mp3', data: utf8('not really sound') },
  ]);

describe('Song', () => {
  it('gives the very same bytes back when nothing changed, or everything was undone', () => {
    const song = new Song('x.osz', osz(), 'k');
    expect(song.export()).toBe(song.bytes);
    const c = song.chart(0).chart;
    c.edit(g => g.add({ col: 0, time: 5000, end: null }));
    c.undo();
    expect(song.export()).toBe(song.bytes);
    expect(song.summary()).toEqual([]);
  });

  it('is called as the settings say now: in its own language, else romanised, else as the file', () => {
    const song = new Song('my file.osz', osz(), 'k');
    expect(song.heading).toEqual({ title: '지어낸 곡', artist: '아무개', creator: 'somebody else' });
    song.info.set('titleUnicode', '새 제목');
    song.info.set('artistUnicode', '');
    song.info.set('creator', 'me');
    expect(song.heading).toEqual({ title: '새 제목', artist: 'Nobody', creator: 'me' });
    song.info.set('titleUnicode', '');
    expect(song.heading.title).toBe('Made Up // not a comment');
    song.info.set('title', '');
    song.info.set('artist', '');
    expect(song.heading).toEqual({ title: 'my file', artist: '', creator: 'me' });
  });
  it('names nobody for the practice song, until someone is written in', () => {
    const song = new Song('x.osz', osz(), `${DEMO.key}1`);
    expect(song.heading).toEqual({ title: '지어낸 곡', artist: '', creator: '' });
    song.info.set('creator', 'me');
    expect(song.heading).toEqual({ title: '지어낸 곡', artist: '', creator: 'me' });
  });

  /** what a tap does to an empty cell */
  const put = (chart: ChartDoc, col: number, time: number, end: number | null = null): void =>
    void chart.edit(g => g.add({ col, time, end, line: chart.goneNote(col, time)?.line ?? null }));
  const HIT = '475,192,1000,5,8,2:3:1:70:clap.wav';
  const withHit = (): Uint8Array =>
    writeZip(null, new Map(), [{ name: 'a.osu', data: utf8(sampleOsu({ difficulty: 'A', objects: ['36,192,1000,1,0,0:0:0:0:', HIT, '36,192,1400,1,4,0:0:0:0:'] })) }]);
  const lineAt = (song: Song, start: string): string | undefined =>
    new TextDecoder().decode(readEntry(openOsz(song.export()).zip.entries[0]!)).split(/\r?\n/).find(l => l.startsWith(start));

  it('a note taken away and put back by hand is no change, whatever else changes', () => {
    const song = new Song('x.osz', withHit(), 'k');
    const { chart } = song.chart(0);
    const n = chart.notes.sorted.find(o => o.col === 6)!;
    chart.edit(g => g.remove(n.id));
    put(chart, 6, 1000);
    expect(song.summary()).toEqual([]);
    expect(song.export()).toBe(song.bytes);
    put(chart, 3, 1700);
    expect(song.summary()[0]).toMatchObject({ added: 1, removed: 0 });
    expect(lineAt(song, '475,')).toBe(HIT);
    for (let i = 0; i < 3; i++) chart.undo();
    expect(song.export()).toBe(song.bytes);
    for (let i = 0; i < 3; i++) chart.redo();
    expect(lineAt(song, '475,')).toBe(HIT);
  });
  it('put back as a long note, or 1 ms beside its old time, it keeps its hitsound and counts as changed', () => {
    const song = new Song('x.osz', withHit(), 'k');
    const { chart } = song.chart(0);
    const away = (): void => void chart.edit(g => g.remove(chart.notes.sorted.find(o => o.col === 6)!.id));
    away();
    put(chart, 6, 1000, 1400);
    expect(lineAt(song, '475,')).toBe('475,192,1000,132,8,1400:2:3:1:70:clap.wav');
    expect(song.summary()[0]).toMatchObject({ added: 1, removed: 1 });
    away();
    put(chart, 6, 999);
    expect(lineAt(song, '475,')).toBe('475,192,999,5,8,2:3:1:70:clap.wav');
    expect(chart.goneNote(6, 1000)).toBeNull(); // in use
    expect(chart.goneNote(6, 1100)).toBeNull();
    // and the next visit still knows
    const again = new Song('x.osz', song.bytes, 'k', song.keep());
    expect(again.export()).toEqual(song.export());
    const later = again.chart(0).chart;
    later.edit(g => g.remove(later.notes.sorted.find(o => o.col === 6)!.id));
    put(later, 6, 1000);
    expect(again.export()).toBe(again.bytes);
  });
  describe('hitsounds after the next visit', () => {
    const SOUNDS = ['36,192,1000,1,2,0:0:0:0:', '109,192,1000,1,4,0:0:0:0:', '475,192,1000,5,8,2:3:1:70:clap.wav', '182,192,1400,132,0,1800:1:2:3:40:x.wav', '182,192,2200,1,0,0:0:0:0:'];
    const file = (): Uint8Array => writeZip(null, new Map(), [{ name: 'a.osu', data: utf8(sampleOsu({ objects: SOUNDS })) }]);
    const edits: Record<string, (chart: ChartDoc) => void> = {
      moved: c => void c.edit(g => c.notes.sorted.slice().forEach(n => g.replace(n.id, { time: n.time + 100, end: n.end && n.end + 100 }))),
      mirrored: c => void c.edit(g => c.notes.sorted.slice().forEach(n => g.replace(n.id, { col: 6 - n.col }))),
      'lanes swapped, one new, one gone': c =>
        void c.edit(g => {
          const [a, b, , , e] = c.notes.sorted.slice();
          g.replace(a!.id, { col: b!.col });
          g.replace(b!.id, { col: a!.col });
          g.remove(e!.id);
          g.add({ col: 3, time: 1000, end: null });
        }),
    };
    it.each(Object.entries(edits))('%s', (_, change) => {
      const song = new Song('x.osz', file(), 'k');
      change(song.chart(0).chart);
      const again = new Song('x.osz', song.bytes, 'k', song.keep());
      expect(again.export()).toEqual(song.export());
      expect(again.summary()).toEqual(song.summary());
    });
    it('records without lines, or with wrong ones, still open', () => {
      const song = new Song('x.osz', file(), 'k');
      song.chart(0).chart.edit(g => g.add({ col: 4, time: 3000, end: null }));
      const { bytes, lines } = song.keep().charts[0]!;
      for (const other of [undefined, [], lines!.map(() => 1), lines!.map(l => l && l + 1000)]) {
        const again = new Song('x.osz', song.bytes, 'k', { charts: [{ index: 0, bytes, lines: other }] });
        expect(again.export()).toEqual(song.export());
      }
    });
  });

  it('a hitsound that did get lost shows in the summary', () => {
    const song = new Song('x.osz', withHit(), 'k');
    const { chart } = song.chart(0);
    chart.edit(g => g.remove(chart.notes.sorted.find(o => o.col === 6)!.id));
    chart.edit(g => g.add({ col: 6, time: 1000, end: null }));
    expect(song.summary()[0]).toMatchObject({ added: 1, removed: 1 });
  });

  it('exports the edited difficulty and leaves everything else alone', () => {
    const song = new Song('x.osz', osz(), 'k');
    song.chart(1).chart.edit(g => {
      g.remove(song.chart(1).chart.notes.sorted[0]!.id);
      g.add({ col: 6, time: 5000, end: 5600 });
      g.add({ col: 0, time: 5000, end: null });
    });
    expect(song.summary()).toEqual([{ index: 1, name: 'B', made: false, added: 2, removed: 1, notes: song.set.difficulties[1]!.doc!.chart.notes.length + 1, changes: [] }]);
    const out = openOsz(song.export());
    for (const i of [0, 2]) expect(readEntry(out.zip.entries[i]!)).toEqual(readEntry(song.set.zip.entries[i]!));
    expect(out.difficulties[1]!.doc!.chart.notes.filter(n => n.time === 5000).map(n => [n.col, n.end])).toEqual([[0, null], [6, 5600]]);
  });

  it('goes on from what was kept, and still compares with the opened file', () => {
    const first = new Song('x.osz', osz(), 'k');
    first.chart(0).chart.edit(g => g.add({ col: 0, time: 5000, end: null }));
    const kept = first.keep();
    const again = new Song('x.osz', first.bytes, 'k', kept);
    expect(again.summary()).toMatchObject([{ index: 0, name: 'A', added: 1, removed: 0 }]);
    expect(again.export()).toEqual(first.export()); // without opening the chart
    const { chart } = again.chart(0);
    chart.edit(g => g.add({ col: 1, time: 5000, end: null }));
    expect(again.summary()[0]).toMatchObject({ added: 2, removed: 0 });
    chart.undo();
    chart.edit(g => g.remove(chart.notes.sorted.find(n => n.time === 5000)!.id));
    expect(again.export()).toBe(again.bytes);
  });
});

describe('practice song', () => {
  const song = new Song('demo.osz', demoOsz(), 'd');
  const { doc, chart } = song.chart(0);
  it('is an editable 7K chart of about 40 s that writes back to the same bytes', () => {
    expect(doc.readOnly).toEqual([]);
    expect(doc.issues).toEqual([]);
    expect(song.export()).toBe(song.bytes);
    expect(chart.notes.lastTime()).toBeGreaterThan(36_000);
    expect(chart.notes.lastTime()).toBeLessThan(45_000);
    expect(song.chart(0).diff.audio).not.toBeNull();
  });
  it('has everything there is to look at: BPM change, SV, a stop, streams, chords, long notes', () => {
    const { notes } = doc.chart;
    expect(bpmRange(doc.chart.points, chart.notes.lastTime()).text).toBe('150–180');
    expect(marksOf(doc.chart.points).map(m => m.text)).toContain('×0.01');
    expect(notes.filter(n => n.end !== null).length).toBeGreaterThan(8);
    const chords = new Map<number, number>();
    for (const n of notes) chords.set(n.time, (chords.get(n.time) ?? 0) + 1);
    expect(Math.max(...chords.values())).toBe(7);
  });
  it('has no two notes on top of each other, and every note on the grid', () => {
    const grid = new SnapGrid(doc.chart.points);
    const until = new Array<number>(7).fill(-1);
    for (const n of chart.notes.sorted) {
      expect(n.time).toBeGreaterThan(until[n.col]!);
      until[n.col] = n.end ?? n.time;
      expect(grid.snapOf(n.time)).not.toBeNull();
    }
  });
});

describe('small calculations', () => {
  it('counts changes by place', () => {
    const n = (col: number, time: number, end: number | null = null) => ({ id: 0, col, time, end, line: null });
    expect(countChanges([n(0, 1), n(1, 1)], [n(1, 1), n(2, 1)])).toEqual({ added: 1, removed: 1 });
    expect(countChanges([n(0, 1), n(0, 1)], [n(0, 1)])).toEqual({ added: 0, removed: 1 });
    expect(countChanges([n(0, 1)], [n(0, 1, 5)])).toEqual({ added: 1, removed: 1 });
  });
  it('numbers measures through red lines', () => {
    const red = (time: number, beatLength: number, meter: number, line: number) => ({ time, beatLength, meter, uninherited: true, line });
    const at = measureCounter(new SnapGrid([red(1000, 500, 4, 0), red(6000, 250, 3, 1)]));
    // 1000, 3000 and 5000 start measures 1-3; the third is cut short by the red line
    expect([900, 1000, 2999, 3000, 5999, 6000, 6749, 6750].map(at)).toEqual([0, 1, 1, 2, 3, 4, 4, 5]);
  });
  it('names the export', () => {
    expect(exportName('Some - Song (x).osz', '-edit', 120)).toBe('Some - Song (x)-edit.osz');
    expect(exportName('a.olz', '-edit', 120)).toBe('a-edit.osz');
    expect(exportName('a-edit.osz', '-edit', 120)).toBe('a-edit2.osz');
    expect(exportName('a-edit2.osz.zip', '-edit', 120)).toBe('a-edit3.osz');
    expect(exportName('a/b:c', '-edit', 120)).toBe('a_b_c-edit.osz');
    expect(clockText(83_456.9)).toBe('1:23.456');
    expect(clockText(-500)).toBe('-0:00.500');
  });
});
