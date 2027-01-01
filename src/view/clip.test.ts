import { describe, expect, it } from 'vitest';
import { ChartDoc, type Divisor, SnapGrid } from '../core/time';
import type { Note, TimingPoint } from '../core/types';
import { type Cells, copy, flip, lopsided, mirrored, notesIn, paste, planPaste } from './clip';
import { EditView } from './edit-view';

const red = (time: number, beatLength: number, line = 0): TimingPoint => ({ time, beatLength, meter: 4, uninherited: true, line });
type N = [col: number, time: number, end?: number];
function make(notes: N[], points = [red(0, 400)], o: { keys?: number; div?: Divisor; to?: number; fixed?: N[] } = {}) {
  const all = notes.map(([col, time, end], id): Note => ({ id, col, time, end: end ?? null, line: id + 10 }));
  const fixed = (o.fixed ?? []).map(([col, time, end]) => ({ col, time, end: end ?? null }));
  const v = new EditView(new ChartDoc({ keys: o.keys ?? 7, notes: all, points }), new SnapGrid(points), 400, 0, o.to ?? 60_000, fixed);
  v.resize(384, 474);
  v.setDiv(o.div ?? 4);
  const cells = (left: number, right: number, from: number, to: number): Cells => ({ left, right, low: v.snap(from), high: v.snap(to) });
  const take = (c: Cells) => copy(v, c, notesIn(v, c));
  const text = (list: readonly { col: number; time: number; end: number | null }[]): string[] => list.map(n => `${n.col}:${n.time}${n.end === null ? '' : `-${n.end}`}`);
  const plan = (c: Cells, time: number, lane = c.left, clip = take(c)) => planPaste(v, clip, { beat: v.grid.beatOf(v.snap(time)), lane });
  return { v, cells, take, text, plan, notes: () => text(v.chart.notes.sorted), lines: () => v.chart.notes.sorted.map(n => n.line) };
}

describe('beats over red lines', () => {
  it('count on through them, and come back as the time of that row', () => {
    const grid = new SnapGrid([red(0, 400), red(6400, 300, 1), red(12_400, 1000 / 3, 2)]); // 16 beats, 20 beats
    for (const [time, beat] of [[-800, -2], [0, 0], [6300, 15.75], [6400, 16], [6475, 16.25], [12_400, 36], [12_733, 37], [13_066, 38], [13_177, 38 + 1 / 3]] as const) {
      expect(grid.beatAt(time), `${time}`).toBeCloseTo(beat, 9);
      expect(grid.placeOf(beat).time).toBe(time);
    }
  });
  it('a red line some ms off the beat counts as on it; one in the middle of a beat cuts it', () => {
    for (const off of [-20, -1, 1, 20]) {
      const grid = new SnapGrid([red(0, 400), red(1600 + off, 400, 1)]);
      expect(grid.beatAt(1600 + off)).toBe(4);
      expect(grid.beatAt(2000 + off)).toBe(5);
      expect(grid.placeOf(5).time).toBe(2000 + off);
    }
    expect(new SnapGrid([red(0, 400), red(1400, 400, 1)]).beatAt(1800)).toBe(4.5);
  });
  it('every row of every snap comes back to the ms, also where a beat has no whole ms', () => {
    const grid = new SnapGrid([red(13, 60_000 / 173), red(13 + Math.round((60_000 / 173) * 64), 60_000 / 191, 1)]);
    for (const div of [2, 3, 4, 6, 8, 12, 16] as const) for (const t of grid.ticks(13, 60_000, div)) expect(grid.placeOf(grid.beatOf(t)).time, `1/${div} ${t.exact}`).toBe(t.time);
  });
  it('a red line that is over at once counts for nothing, and several in a row neither', () => {
    for (const jumps of [[red(3200, 0.05, 1)], [red(3200, 0.05, 1), red(3201, 1e6, 2), red(3202, 0.05, 3)]]) {
      const back = 3200 + jumps.length;
      const grid = new SnapGrid([red(0, 400), ...jumps, red(back, 400, 9)]);
      for (const t of [3200, back]) expect([grid.beatAt(t), grid.beatOf(grid.nearest(t, 4))]).toEqual([8, 8]);
      expect(grid.beatAt(back + 400)).toBe(9);
      expect([7.75, 8, 8.25].map(b => grid.placeOf(b).time)).toEqual([3100, back, back + 100]);
    }
  });
  it('a note 1 ms before a red line is on it, as on the screen', () => {
    const grid = new SnapGrid([red(0, 400), red(4000, 300, 1)]);
    expect([grid.beatAt(3999), grid.beatAt(3998)]).toEqual([10, 9.995]);
  });
  it('off the grid a place keeps its distance', () => {
    const grid = new SnapGrid([red(1000, 400)]);
    expect(grid.placeOf(grid.beatAt(2007) + 4).time).toBe(3607);
  });
});

describe('copy and paste', () => {
  it('takes the notes whose head is selected, whole', () => {
    const s = make([[0, 400], [1, 300, 900], [1, 1000, 4000], [2, 1200], [3, 800]]);
    const c = s.cells(0, 2, 400, 1100);
    expect(s.text(notesIn(s.v, c))).toEqual(['0:400', '1:1000-4000']);
    expect(s.take(c)).toMatchObject({ width: 3, beats: 2, notes: [{ lane: 0, at: 0 }, { lane: 1, at: 1.5, end: 9 }] });
    expect(s.text(s.plan(c, 8000, 4).add)).toEqual(['4:8000', '5:8600-11600']);
  });
  it('1/3 notes under 1/4 snap keep their place in the beat, and 1/16 ones too', () => {
    const s = make([[0, 1333], [1, 1466], [2, 1600], [3, 1625]], [red(1000, 400)]);
    expect(s.text(s.plan(s.cells(0, 3, 1000, 1700), 9000).add)).toEqual(['0:9333', '1:9466', '2:9600', '3:9625']);
  });
  it('at another BPM the beats stay, not the ms', () => {
    const s = make([[0, 0], [1, 100], [2, 133], [3, 200, 800]], [red(0, 400), red(6400, 300, 1)]);
    expect(s.text(s.plan(s.cells(0, 3, 0, 300), 6400).add)).toEqual(['0:6400', '1:6475', '2:6500', '3:6550-7000']);
  });
  it('over a red line the notes behind it are on its beats', () => {
    const s = make([[0, 0], [1, 400], [2, 800], [3, 1200]], [red(0, 400), red(6400, 300, 1)]);
    expect(s.text(s.plan(s.cells(0, 3, 0, 1500), 5600).add)).toEqual(['0:5600', '1:6000', '2:6400', '3:6700']);
  });
  it('over red lines that only make the scroll jump it stays on the grid', () => {
    const s = make([[0, 2400], [1, 2800], [2, 3201], [3, 3601], [4, 3200, 3401]], [red(0, 400), red(3200, 0.05, 1), red(3201, 400, 2)]);
    expect(s.text(s.plan(s.cells(0, 4, 2400, 3900), 4001).add)).toEqual(['0:4001', '1:4401', '2:4801', '3:5201', '4:4801-5001']);
    expect(s.text(s.plan(s.cells(3, 3, 3601, 3601), 2400).add)).toEqual(['3:2400']);
  });
  it('two notes that would be one, and a long note without length, are written once and not at all', () => {
    const s = make([[0, 1600], [0, 1620], [1, 1600, 1620]], [red(0, 400), red(1620, 400, 1)]);
    const plan = s.plan(s.cells(0, 1, 1600, 1620), 8020);
    expect([s.text(plan.add), s.text(plan.out)]).toEqual([['0:8020'], ['0:8020', '1:8020-8020']]);
  });
  it('two notes that a red line brings nearer than 8 ms are one; as near as they were copied they may be', () => {
    const s = make([[0, 1575], [0, 1600], [1, 5000, 5100], [1, 5100], [2, 5000], [2, 5005]], [red(0, 400), red(1600, 400, 1), red(8000 + 1580, 400, 2)]);
    const plan = s.plan(s.cells(0, 0, 1575, 1600), 9575);
    expect([s.text(plan.add), s.text(plan.out)]).toEqual([['0:9575'], ['0:9580']]);
    expect(s.text(s.plan(s.cells(1, 2, 5000, 5100), 7000).add)).toEqual(['1:7000-7100', '1:7100', '2:7000', '2:7005']);
  });
  it('a note that is there already, the very same, is neither written nor left out', () => {
    const s = make([[0, 400], [1, 500, 700], [2, 600], [0, 2000], [1, 2100, 2300], [2, 2100, 2200]]);
    const plan = s.plan(s.cells(0, 2, 400, 700), 2000);
    expect([s.text(plan.add), s.text(plan.out)]).toEqual([[], ['2:2200']]);
    expect(s.plan(s.cells(0, 2, 400, 700), 400)).toEqual({ add: [], out: [] });
  });
  it('is written as by hand: the rest of a ms is cut off, and a chord that is there decides', () => {
    const beat = 1000 / 3;
    const s = make([[0, 0], [1, 333], [2, 667], [6, 8667]], [red(0, beat)]);
    expect(s.text(s.plan(s.cells(0, 2, 0, 900), 8000).add)).toEqual(['0:8000', '1:8333', '2:8667']);
  });
  it('cut and put back mirrored, a chord stays one time though only one of its notes was in the file there', () => {
    const s = make([[1, 667], [2, 667, 2001]], [red(0, 1000 / 3)]);
    const c = s.cells(1, 3, 667, 667);
    const clip = s.take(c);
    s.v.chart.edit(g => [0, 1].forEach(id => g.remove(id)));
    const plan = planPaste(s.v, mirrored(clip), { beat: 2, lane: 1 });
    expect(s.text(plan.add)).toEqual(['3:667', '2:667-2001']);
    paste(s.v, planPaste(s.v, clip, { beat: 2, lane: 1 }));
    expect([s.notes(), s.lines()]).toEqual([['1:667', '2:667-2001'], [10, 11]]);
  });
  it('what collides is not written, the rest is, and nothing that is there changes', () => {
    const there: N[] = [
      [0, 7600, 8000], [0, 8100], // its end is where the new note would be
      [1, 8200], [1, 8400], [2, 7991], [2, 8009], [3, 8000], [4, 8350],
    ];
    const s = make([[0, 0], [1, 0, 300], [2, 0], [3, 100], [4, 0, 300], ...there]);
    const plan = s.plan(s.cells(0, 4, 0, 300), 8000);
    expect([s.text(plan.add), s.text(plan.out)]).toEqual([['2:8000', '3:8100', '4:8000-8300'], ['0:8000', '1:8000-8300']]);
    const was = s.notes();
    const change = paste(s.v, plan)!;
    expect([change.added.length, change.removed.length]).toEqual([3, 0]);
    expect(was.filter(n => !s.notes().includes(n))).toEqual([]);
    s.v.chart.undo();
    expect([s.v.chart.canUndo, s.notes()]).toEqual([false, was]);
  });
  it('nearer than 8 ms is a collision', () => {
    const s = make([[0, 0], [0, 7993], [1, 8007], [1, 0]]);
    expect(s.text(s.plan(s.cells(0, 1, 0, 0), 8000).out)).toEqual(['0:8000', '1:8000']);
  });
  it('a pattern whose long note ends where it begins again: the note there is left out, not the long one', () => {
    const s = make([[0, 400, 800], [1, 600]]);
    const c = s.cells(0, 1, 400, 700);
    paste(s.v, s.plan(c, 1200));
    const plan = s.plan(c, 800);
    expect([s.text(plan.add), s.text(plan.out)]).toEqual([['1:1000'], ['0:800-1200']]);
  });
  it('rows are closer than that at absurd BPM: then neighbours are none', () => {
    const s = make([[0, 0], [0, 990], [0, 1010]], [red(0, 40)], { div: 4 });
    s.v.ppb = 1056;
    expect(s.text(s.plan(s.cells(0, 0, 0, 0), 1000).add)).toEqual(['0:1000']);
  });
  it('outside the song, beside the lanes and on what cannot be edited nothing is written', () => {
    const s = make([[0, 400], [1, 800], [2, 400, 1600], [3, 400]], undefined, { to: 10_000, fixed: [[3, 9700, 9900]] });
    const c = s.cells(0, 3, 400, 1100);
    const plan = s.plan(c, 9700);
    expect(s.text(plan.add)).toEqual(['0:9700']);
    expect(s.text(plan.out)).toEqual(['1:10100', '2:9700-10900', '3:9700']);
    expect(s.text(s.plan(c, 5000, 5).out).map(t => t[0])).toEqual(['7', '8']);
    // a note a little before the first selected row
    const early = make([[0, 1560], [1, 1600]]);
    expect(early.text(early.plan(early.cells(0, 1, 1600, 1600), 0).out)).toEqual(['0:-40']);
  });
  it('the whole of a large chart in a moment', () => {
    const s = make(Array.from({ length: 6000 }, (_, i): N => [i % 7, Math.floor(i / 2) * 20]), undefined, { to: 200_000 });
    const c = s.cells(0, 6, 0, 60_000);
    const t = performance.now();
    const clip = s.take(c);
    expect(paste(s.v, planPaste(s.v, clip, { beat: clip.beats, lane: 0 }))!.added).toHaveLength(6000);
    expect(performance.now() - t).toBeLessThan(500);
  });
});

describe('flip', () => {
  it('left and right within the lanes, times and lines stay; twice is nothing', () => {
    const s = make([[0, 400], [1, 500, 900], [2, 700], [5, 500]]);
    const c = s.cells(0, 3, 400, 700);
    flip(s.v, c, notesIn(s.v, c));
    expect([s.notes(), s.lines()]).toEqual([['3:400', '2:500-900', '5:500', '1:700'], [10, 11, 13, 12]]);
    flip(s.v, c, notesIn(s.v, c));
    expect(s.notes()).toEqual(['0:400', '1:500-900', '5:500', '2:700']);
  });
  it('one that would hit what is outside is left out, the others are mirrored, what is there stays', () => {
    const s = make([[0, 400, 1600], [1, 500], [3, 1200], [3, 2000], [2, 300, 395]], undefined, { fixed: [[5, 300, 500]] });
    const c = s.cells(0, 3, 400, 700);
    const { change, out } = flip(s.v, c, notesIn(s.v, c));
    expect([s.text(out), change!.added.length, change!.removed.length]).toEqual([['3:400-1600'], 1, 2]);
    expect(s.notes()).toEqual(['2:300-395', '2:500', '3:1200', '3:2000']);
    s.v.chart.undo();
    expect([s.notes().length, s.v.chart.canUndo]).toEqual([5, false]);
    const wide = s.cells(0, 5, 400, 700); // onto what cannot be edited
    expect(s.text(flip(s.v, wide, notesIn(s.v, wide)).out)).toEqual(['5:400-1600']);
    expect(s.notes()).toEqual(['2:300-395', '4:500', '3:1200', '3:2000']);
  });
  it('the middle lane stays as it is, whatever stands close to it', () => {
    const s = make([[0, 400], [3, 400, 800], [3, 800], [3, 1200]], undefined, { fixed: [[3, 300, 395]] });
    const c = s.cells(0, 6, 400, 400);
    expect(flip(s.v, c, notesIn(s.v, c)).out).toEqual([]);
    expect(s.notes()).toEqual(['3:400-800', '6:400', '3:800', '3:1200']);
  });
  it('knows when it changes nothing', () => {
    const n = (lane: number, at = 0, end: number | null = null) => ({ lane, at, end });
    expect(lopsided([n(0), n(3)], 4)).toBe(false);
    expect(lopsided([n(1)], 3)).toBe(false);
    expect(lopsided([n(0), n(3, 0, 1)], 4)).toBe(true);
    expect(lopsided([n(0), n(2)], 4)).toBe(true);
  });
});
