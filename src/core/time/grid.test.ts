import { describe, expect, it } from 'vitest';
import { GRID } from '../numbers';
import type { TimingPoint } from '../types';
import { SnapGrid, tickColor, type Divisor } from './grid';
import { NoteIndex } from './notes';
import { retime } from './retime';

let line = 0;
const red = (time: number, beatLength: number, meter = 4): TimingPoint => ({ time, beatLength, meter, uninherited: true, line: line++ });
const times = (g: SnapGrid, from: number, to: number, div: Divisor) => g.ticks(from, to, div).map(t => t.time);

describe('tick times', () => {
  it('floors each tick, computed from its number', () => {
    // 180 BPM: beat 333.333333333333 (as files write it), offset 100, 1/4
    // n=1: 100 + 83.33 = 183.33   n=2: 266.67   n=3: 350 - 2.5e-13 -> 349   n=4: 433.33
    // n=12 (3 beats): 100 + 999.999999999999 -> 1099, not 1100: the file's beat is a hair short
    const g = new SnapGrid([red(100, 333.333333333333)]);
    expect(times(g, 100, 440, 4)).toEqual([100, 183, 266, 349, 433]);
    expect(g.tick(0, 12, 4).time).toBe(1099);
  });

  it('does not accumulate rounding', () => {
    // 170 BPM, beat 352.941176470588 ms. Beat 1000 = 352941.176470588 -> 352941.
    // Adding floored beats would give 352 * 1000 = 352000.
    expect(new SnapGrid([red(0, 352.941176470588)]).tick(0, 16000, 16).time).toBe(352941);
  });

  it('keeps a fractional offset until the end', () => {
    // 10.7 + 3 * 100.4 / 2 = 10.7 + 150.6 = 161.3 -> 161 (flooring the offset first would give 160)
    expect(new SnapGrid([red(10.7, 100.4)]).tick(0, 3, 2).time).toBe(161);
  });

  it('gives the same place the same time on every snap', () => {
    for (const beat of [333.333333333333, 352.941176470588, 342.857142857143, 60000 / 187, 271.493212669683]) {
      const g = new SnapGrid([red(37, beat)]);
      const known = new Map<string, number>();
      for (const div of GRID.divisors) {
        for (let n = 0; n < 200 * div; n++) {
          const t = g.tick(0, n, div);
          const place = String((n * 48) / div); // all divisors divide 48
          expect(t.time).toBe(known.get(place) ?? t.time);
          known.set(place, t.time);
          expect(Math.abs(t.exact - (37 + (n * beat) / div))).toBeLessThan(1e-9);
        }
      }
    }
  });

  it('counts backwards before the first red line', () => {
    // beat 400, offset 1000, 1/2 = 200: 600 is n=-2, 800 is n=-1. Meter 4: measures at 1000 and -600.
    const g = new SnapGrid([red(1000, 400)]);
    expect(g.ticks(550, 1000, 2).map(t => [t.n, t.time, t.role, t.measure])).toEqual([
      [-2, 600, 1, false],
      [-1, 800, 2, false],
      [0, 1000, 1, true],
    ]);
    expect(g.measures(-700, 1000).map(t => t.time)).toEqual([-600, 1000]);
  });

  it('falls back to 60 BPM from 0 without red lines', () => {
    expect(times(new SnapGrid([]), 0, 2000, 1)).toEqual([0, 1000, 2000]);
    expect(times(new SnapGrid([{ time: 50, beatLength: -100, meter: 4, uninherited: false, line: 0 }]), 0, 1000, 2)).toEqual([0, 500, 1000]);
  });
});

describe('roles and colours', () => {
  // role = denominator of n/div in lowest terms
  const table: [Divisor, number[]][] = [
    [1, [1, 1]],
    [2, [1, 2]],
    [3, [1, 3, 3]],
    [4, [1, 4, 2, 4]],
    [6, [1, 6, 3, 2, 3, 6]],
    [8, [1, 8, 4, 8, 2, 8, 4, 8]],
    [12, [1, 12, 6, 4, 3, 12, 2, 12, 3, 4, 6, 12]],
    [16, [1, 16, 8, 16, 4, 16, 8, 16, 2, 16, 8, 16, 4, 16, 8, 16]],
  ];
  it.each(table)('1/%i', (div, roles) => {
    const g = new SnapGrid([red(0, 480)]);
    expect(roles.map((_, n) => g.tick(0, n, div).role)).toEqual(roles);
    expect(roles.map((_, n) => g.tick(0, n - 10 * div, div).role)).toEqual(roles);
  });
  it('has a colour for every role', () => {
    for (const d of GRID.divisors) expect(tickColor(d)).toMatch(/^#[0-9a-f]{6}$/);
  });
});

describe('several red lines', () => {
  // A: 0, beat 500, 4/4.  B: 1900, beat 300, 3/4.  1/2 snap: A 250 ms, B 150 ms.
  // A: 0 250 500 750 1000 1250 1500 1750 (2000 is past B), B: 1900 2050 2200 2350 2500
  const g = new SnapGrid([red(0, 500), red(1900, 300, 3)]);

  it('restarts the grid at each', () => {
    expect(times(g, 1400, 2500, 2)).toEqual([1500, 1750, 1900, 2050, 2200, 2350, 2500]);
    expect(g.ticks(1750, 2050, 2).map(t => [t.section, t.n, t.role, t.measure])).toEqual([
      [0, 7, 2, false],
      [1, 0, 1, true],
      [1, 1, 2, false],
    ]);
  });

  it('restarts measures, with the meter of each', () => {
    // A: 0 (next 2000, past B); B: every 900 -> 1900 2800 3700
    expect(g.measures(-100, 3700).map(t => t.time)).toEqual([0, 1900, 2800, 3700]);
  });

  it('a red line without its first measure line keeps the one of the section before (measured in lazer)', () => {
    const near = (a: ReturnType<typeof red>, b: ReturnType<typeof red>): number[] => {
      const s = new SnapGrid([a, b]);
      return s.playMeasures(500, b.time + 100, new Set([s.sections[1]!.line])).map(t => +t.exact.toFixed(3)).filter(t => Math.abs(t - b.time) < 5);
    };
    expect(near(red(437, 500), red(16437, 400))).toEqual([16437]);
    expect(near(red(437, 1000 / 3), red(11104, 400))).toEqual([11103.667]);
    expect(near(red(437, 500), red(16440, 400))).toEqual([16437]);
    expect(near(red(437, 500), red(16436, 400))).toEqual([]);
  });

  it('measure lines of the play view', () => {
    // from 0, and to last note + 1 + 900: 3000 + 901 = 3901
    expect(g.playMeasures(250, 3000).map(t => t.time)).toEqual([0, 1900, 2800, 3700]);
    // red line at -1000, beat 400, 4/4: -1000 600 2200; nothing before 0; end 700 + 1 + 1600 = 2301
    expect(new SnapGrid([red(-1000, 400)]).playMeasures(10, 700).map(t => t.time)).toEqual([600, 2200]);
    // lines that leave their first measure line out: the first one from 0 on counts
    expect(g.playMeasures(250, 3000, new Set([g.sections[1]!.line])).map(t => t.time)).toEqual([0, 2800, 3700]);
    const early = new SnapGrid([red(-1000, 400)]);
    expect(early.playMeasures(10, 700, new Set([early.sections[0]!.line])).map(t => t.time)).toEqual([2200]);
    expect(new SnapGrid([]).playMeasures(10, 5000)).toEqual([]);
    // red line at 500: nothing is made before it
    expect(new SnapGrid([red(500, 400)]).playMeasures(10, 700).map(t => t.time)).toEqual([500, 2100]);
  });

  it('steps row by row over the seam, both ways', () => {
    const start = g.nearest(1500, 2);
    const forward = [0, 1, 2, 3, 4].map(k => g.step(start, k).time);
    expect(forward).toEqual([1500, 1750, 1900, 2050, 2200]);
    expect([0, 1, 2, 3, 4].map(k => g.step(g.step(start, 4), -k).time)).toEqual([...forward].reverse());
    expect(g.step(start, -8).time).toBe(-500);
  });

  it('nearest looks across the seam', () => {
    // between 1750 and 1900 the middle is 1825
    expect(g.nearest(1824, 2).time).toBe(1750);
    expect(g.nearest(1825, 2).time).toBe(1900);
    expect(g.nearest(2600, 2).time).toBe(2650); // 1900 + 5*150 = 2650 (2500 is 100 away, 2650 is 50)
  });

  it('merges a tick that is the next red line in all but rounding', () => {
    // 3 beats of 333.33.. = 1000 (999.999..), next red line written as 1000 or 1001: one row, not two
    for (const next of [1000, 1001]) {
      const s = new SnapGrid([red(0, 333.333333333333), red(next, 400)]);
      expect(times(s, 600, 1500, 1)).toEqual([666, next, next + 400]);
    }
  });

  it('finds a note floored to just before a fractional red line', () => {
    // red line 1000.6 -> its first tick is 1000, which lies in the section before
    const s = new SnapGrid([red(0, 300), red(1000.6, 400)]);
    expect(s.sectionAt(1000).index).toBe(0);
    expect(s.nearest(1000, 4)).toMatchObject({ section: 1, n: 0, time: 1000 });
    expect(s.snapOf(1000)).toMatchObject({ section: 1, role: 1 });
  });

  it('keeps the first of two red lines at one time', () => {
    expect(new SnapGrid([red(0, 500), red(0, 250)]).sections).toMatchObject([{ beatLength: 500 }]);
  });
});

describe('extreme red lines', () => {
  it('limits the beat and thins out unusable rows', () => {
    // beat 0 -> 6 ms. 1/16 would be 0.375 ms; at least 4 ms apart means every 16th = 6 ms.
    const g = new SnapGrid([red(0, 500), red(1000, 0), red(1100, 500)]);
    expect(times(g, 1000, 1100, 16)).toEqual([1000, 1006, 1012, 1018, 1024, 1030, 1036, 1042, 1048, 1054, 1060, 1066, 1072, 1078, 1084, 1090, 1096, 1100]);
    // beat 40, 1/16 = 2.5 ms -> every 2nd = 5 ms
    expect(times(new SnapGrid([red(0, 40)]), 0, 20, 16)).toEqual([0, 5, 10, 15, 20]);
    expect(g.step(g.nearest(1000, 16), 17).time).toBe(1100);
  });
  it('survives a crowd of red lines within a few ms', () => {
    const g = new SnapGrid([red(0, 500), red(1000, 6), red(1001, 60000), red(1002, 500)]);
    expect(times(g, 990, 1130, 4)).toEqual([1000, 1001, 1002, 1127]);
    expect(g.step(g.nearest(1127, 4), -4).time).toBe(875);
  });
});

describe('rows', () => {
  const g = new SnapGrid([red(13, 352.941176470588), red(5000.4, 271.5), red(5003, 400, 3), red(9000, 6), red(9050, 500)]);

  it('leave no gaps: every time is in exactly the row nearest() names', () => {
    for (const div of GRID.divisors) {
      let row = g.rowAt(-300, div);
      while (row.to < 10000) {
        const next = g.rowOf(g.step(row.tick, 1));
        expect(next.from).toBe(row.to);
        expect(next.tick.exact).toBeGreaterThan(row.tick.exact);
        for (const t of [row.from + 1e-6, row.tick.exact, row.to - 1e-6]) {
          expect(g.nearest(t, div)).toEqual(row.tick);
        }
        row = next;
      }
    }
  });

  it('find notes off the grid', () => {
    // beat 400, 1/4 = 100: rows are [50,150), [150,250) ...  A note at 137 is in the row of 100, one at 150 in that of 200.
    const s = new SnapGrid([red(0, 400)]);
    const notes = new NoteIndex([
      { id: 1, col: 3, time: 137, end: null, line: 1 },
      { id: 2, col: 3, time: 150, end: null, line: 2 },
    ]);
    const at = (t: number) => notes.headsIn(3, s.rowAt(t, 4)).map(n => n.id);
    expect(at(100)).toEqual([1]);
    expect(at(200)).toEqual([2]);
    expect(at(300)).toEqual([]);
    expect(s.snapOf(137)).toBeNull();
  });
});

describe('snapOf', () => {
  it('names the coarsest snap, allowing for less than 1 ms', () => {
    // beat 480: 1/3 = 160, 1/6 = 80, 1/16 = 30, 1/12 = 40, 1/8 = 60
    const g = new SnapGrid([red(0, 480)]);
    const role = (t: number) => g.snapOf(t)?.role ?? null;
    expect([0, 240, 160, 120, 80, 60, 40, 30, 480].map(role)).toEqual([1, 2, 3, 4, 6, 8, 12, 16, 1]);
    expect(role(240.9)).toBe(2);
    expect(role(241)).toBeNull();
  });
  it('recognises whatever the app itself placed', () => {
    const g = new SnapGrid([red(37.3, 352.941176470588)]);
    for (const div of GRID.divisors) {
      for (let n = 0; n < 60 * div; n++) {
        const t = g.tick(0, n, div);
        expect(g.snapOf(t.time)?.role).toBe(t.role);
      }
    }
  });
});

describe('retime', () => {
  it('moves notes to the same tick of a changed BPM and offset', () => {
    // 1/4 tick 5 of beat 400 at 0 = 500 -> beat 333.33.., offset 20: 20 + 5*83.33 = 436.67 -> 436
    const a = new SnapGrid([red(0, 400)]);
    const b = new SnapGrid([red(20, 1000 / 3)]);
    expect(retime(500, a, b)).toBe(436);
    // off the grid: 437 is 1.0925 beats -> 20 + 364.17 = 384.17 -> 384
    expect(retime(437, a, b)).toBe(384);
  });
  it('comes back to the same times', () => {
    const a = new SnapGrid([red(13, 352.941176470588)]);
    const b = new SnapGrid([red(700, 214.2857)]);
    for (const div of GRID.divisors) {
      for (let n = 0; n < 40 * div; n++) {
        const t = a.tick(0, n, div).time;
        expect(retime(retime(t, a, b), b, a)).toBe(t);
      }
    }
  });
});
