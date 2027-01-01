import { describe, expect, it } from 'vitest';
import { ChartDoc, SnapGrid } from '../core/time';
import type { Note, TimingPoint } from '../core/types';
import { EditView } from './edit-view';

const red = (time: number, beatLength: number, line = 0): TimingPoint => ({ time, beatLength, meter: 4, uninherited: true, line });
let id = 0;
const note = (col: number, time: number, end: number | null = null): Note => ({ id: id++, col, time, end, line: null });
function make(notes: Note[], points = [red(0, 400)], fixed: { col: number; time: number; end: number | null }[] = []): EditView {
  const v = new EditView(new ChartDoc({ keys: 7, notes, points }), new SnapGrid(points), 400, 0, 20_000, fixed);
  v.resize(384, 514);
  return v;
}
/** the note a touch at this time means */
const hit = (v: EditView, col: number, time: number): Note | null => v.hit(col, time, v.snap(time));

describe('EditView', () => {
  it('keeps px per beat when the snap changes', () => {
    const v = make([]);
    const y = v.yOf(400);
    for (const div of [2, 3, 6, 16] as const) {
      v.setDiv(div);
      expect(v.yOf(400)).toBe(y);
      expect(v.rowPx(v.snap(0))).toBeCloseTo(176 / div);
    }
  });

  it('at another rate the picture is larger or smaller by it, so that a real second has as many px', () => {
    const v = make([]);
    for (const zoom of [44, 97.3, 176, 1056]) {
      v.rate = 100;
      v.ppb = zoom;
      const second = v.pxPerMs * 1000;
      for (let rate = 25; rate <= 200; rate += 5) {
        v.rate = rate;
        expect((v.pxPerMs * 1000 * rate) / 100, `${zoom} px at ${rate}`).toBeCloseTo(second, 9);
        expect(v.ppb).toBeCloseTo((zoom * 100) / rate, 9);
      }
      v.rate = 100;
      expect(v.ppb).toBe(zoom);
    }
  });
  it('a zoom set at another rate belongs to that rate, and every one of them is scrolled as fast at all the others', () => {
    const v = make([]);
    v.rate = 50;
    v.ppb = 300;
    expect(v.base).toBe(150);
    for (const [rate, far, near] of [[25, 88, 4224], [50, 44, 2112], [75, 44, 1408], [100, 44, 1056], [200, 22, 528]] as const) {
      v.rate = rate;
      expect([v.zoomMin, v.zoomMax]).toEqual([far, near]);
      for (const zoom of [far, near]) {
        v.ppb = zoom;
        for (const other of [25, 50, 100, 200]) {
          v.rate = other;
          expect((v.ppb * other) / 100).toBeCloseTo((zoom * rate) / 100, 9);
        }
        v.rate = rate;
      }
      v.ppb = (150 * 100) / rate;
    }
    // smaller than 1.00x can be pinched to: shown all the same, and a pinch goes on from there
    v.rate = 50;
    v.ppb = 44;
    v.rate = 100;
    expect([v.ppb, v.zoomMin]).toEqual([22, 22]);
    v.ppb = 30;
    expect(v.zoomMin).toBe(30);
    v.ppb = 60;
    expect(v.zoomMin).toBe(44);
  });

  it('of several changed places none is shown when one is in sight, else the nearest', () => {
    const v = make([]);
    v.jump(10_000);
    const at = (): number => v.line;
    const t0 = at();
    v.revealOne([]);
    v.revealOne([100, 10_050, 19_000]);
    expect(at()).toBe(t0);
    v.revealOne([100, 14_000, 19_000]);
    expect(at()).toBeGreaterThan(t0);
    expect(v.yOf(14_000, v.line)).toBeGreaterThanOrEqual(0);
    expect(v.yOf(14_000, v.line)).toBeLessThanOrEqual(514);
  });

  it('zoomed out, only rows that are drawn can be written', () => {
    const v = make([], [red(0, 400), red(4000, 200, 1)]);
    const drawn = (): number[] => v.ticks(0, 800).map(t => t.exact);
    const cases: [number, 2 | 3 | 4 | 6 | 8 | 12 | 16, number][] = [[176, 16, 16], [44, 16, 4], [44, 12, 4], [44, 8, 4], [44, 6, 3], [44, 4, 4], [44, 3, 3], [100, 16, 8], [64, 16, 8]];
    for (const [ppb, div, rows] of cases) {
      v.ppb = ppb;
      v.setDiv(div);
      expect(v.divIn(0), `${ppb} px, 1/${div}`).toBe(rows);
      expect(drawn()).toHaveLength(2 * rows + 1);
      for (let t = 0; t <= 800; t += 7) expect(drawn()).toContain(v.snap(t).exact);
      // a tap up to half a row beside a line writes on that line; the smallest row is still 8 px
      expect(v.rowPx(v.snap(400))).toBeGreaterThanOrEqual(8);
      expect(v.snap(400 + 199 / rows).exact).toBe(400);
      expect(v.endOf(v.snap(400), 1).exact).toBeCloseTo(400 + 400 / rows);
    }
    v.ppb = 44; // half as much room for a beat at twice the BPM
    v.setDiv(4);
    expect([v.divIn(0), v.divIn(1)]).toEqual([4, 2]);
    expect(v.snap(3990)).toMatchObject({ time: 4000, div: 2 });
    expect(v.ticks(3900, 4100).map(t => t.exact)).toEqual([3900, 4000, 4100]);
  });

  it('a note on the line owns its whole row, and nothing beyond it', () => {
    const n = note(2, 1000);
    const v = make([n]);
    expect(hit(v, 2, 951)).toBe(n);
    expect(hit(v, 2, 1049)).toBe(n);
    expect(hit(v, 2, 949)).toBeNull();
    expect(hit(v, 2, 1051)).toBeNull();
    expect(hit(v, 3, 1000)).toBeNull();
  });

  it('a note 1 ms off the line (another tool) is still the note of its cell', () => {
    const points = [red(0, 333.333333333333)];
    const n = note(0, 1000);
    const v = make([n], points);
    expect(v.snap(1000).time).toBe(999);
    expect(hit(v, 0, 1010)).toBe(n);
    expect(v.occupant(0, v.snap(1000))).toBe(n);
  });

  it('a note between the lines leaves the empty line free, and is hit on its bar', () => {
    const n = note(4, 1050); // 1/8 seen in 1/4: halfway
    const v = make([n]);
    expect(hit(v, 4, 1050)).toBe(n);
    expect(hit(v, 4, 1045)).toBe(n); // the half of the bar that reaches into the lower row
    expect(hit(v, 4, 1000)).toBeNull();
    expect(hit(v, 4, 1100)).toBeNull();
  });

  it('every note can be hit at its own time, at every zoom and snap, and never gets a double', () => {
    const times = [1000, 1007, 1033, 1050, 1133, 1300, 1301, 1492, 2222];
    for (const ppb of [44, 100, 176, 400, 1056])
      for (const div of [2, 3, 4, 6, 8, 12, 16] as const) {
        for (const time of times) {
          const n = note(1, time);
          const v = make([n]);
          v.ppb = ppb;
          v.setDiv(div);
          expect(hit(v, 1, time), `${ppb} px, 1/${div}, ${time} ms`).toBe(n);
          for (let t = time - 7; t <= time + 7; t++) {
            if (hit(v, 1, t)) continue;
            expect(Math.abs(v.snap(t).time - time)).toBeGreaterThan(4);
          }
        }
      }
  });

  it('of several notes in one row the nearest is meant', () => {
    const list = [note(1, 1000), note(1, 1050), note(1, 1100), note(1, 1150)];
    const v = make(list);
    v.setDiv(2);
    for (const n of list) expect(hit(v, 1, n.time)).toBe(n);
  });

  it('body and tail belong to the long note', () => {
    const n = note(3, 1000, 1400);
    const v = make([n]);
    for (const t of [1000, 1200, 1390, 1440]) expect(hit(v, 3, t)).toBe(n);
    expect(hit(v, 3, 1460)).toBeNull();
  });

  it('a long note never reaches the next note, the end of the song, or something that cannot be edited', () => {
    const v = make([note(0, 1000), note(1, 1050)], undefined, [{ col: 2, time: 900, end: null }]);
    const start = v.snap(500);
    expect(v.spanUpTo(0, start, 30)).toBe(4);
    expect(v.endOf(start, 4).time).toBe(900);
    expect(v.spanUpTo(1, start, 30)).toBe(5);
    expect(v.spanUpTo(2, start, 30)).toBe(3);
    expect(v.spanUpTo(5, v.snap(19_800), 30)).toBe(2);
    expect(v.blocked(2, v.snap(900))).toBe(true);
  });

  it('the body of something that cannot be edited takes its cells, before and after', () => {
    const v = make([], undefined, [{ col: 2, time: 900, end: 1350.5 }]);
    expect([800, 900, 1100, 1300, 1400].map(t => v.blocked(2, v.snap(t)))).toEqual([false, true, true, true, false]);
    expect(v.blocked(3, v.snap(1100))).toBe(false);
  });

  it('counts rows across a BPM change', () => {
    const v = make([], [red(0, 400), red(1000, 200, 1)]);
    const start = v.snap(800);
    expect(v.rowsTo(start, 900)).toBeCloseTo(1);
    expect(v.rowsTo(start, 1000)).toBeCloseTo(2);
    expect(v.rowsTo(start, 1075)).toBeCloseTo(3.5);
    expect(v.endOf(start, 4).time).toBe(1100);
  });

  it('rests where playing stopped, on a row or not, and goes back to the rows with the next move', () => {
    const v = make([]);
    v.rest(1234.5);
    expect([v.view, v.line, v.advance(0.016)]).toEqual([1234.5, 1234.5, false]);
    v.setDiv(8);
    expect(v.line).toBe(1250);
    v.rest(99_999);
    expect(v.view).toBe(20_000);
  });

  it('draws notes as high all through a section, and past one that is lower than a note', () => {
    const v = make([], [red(0, 400), red(1030, 3), red(1036, 400), red(3036, 100)]);
    const at = (time: number): number => {
      v.rest(time);
      return v.noteH();
    };
    expect([0, 1015, 1029, 1031, 1035, 1040, 2000].map(at)).toEqual([14, 14, 14, 14, 14, 14, 14]);
    expect(at(3100)).toBeCloseTo(44 / 4 - 2);
  });

  it('stays inside the song, on a row', () => {
    const v = make([], [red(130, 400)]);
    expect(v.snap(-500).exact).toBe(30);
    expect(v.snap(1e9).exact).toBeLessThanOrEqual(20_000);
    expect(v.outside(-40)).toBe(true);
    expect(v.outside(0)).toBe(false);
    v.release(-6000);
    expect(v.line).toBe(30);
  });
});
