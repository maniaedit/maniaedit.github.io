import { describe, expect, it } from 'vitest';
import type { TimingPoint } from '../types';
import { effectivePoints } from './points';
import { ScrollCache, ScrollModel, lastNoteTime, mostCommonBeatLength, scrollTimeRange } from './scroll';

/** Lines in file order: ['r', time, beatLength] or ['g', time, SV as written]. */
type Line = ['r' | 'g', number, number];
const file = (...lines: Line[]): TimingPoint[] =>
  lines.map(([kind, time, beatLength], line) => ({ time, beatLength, meter: 4, uninherited: kind === 'r', line }));
const sv = (x: number) => -100 / x;

describe('effective points', () => {
  const svAt0 = (...lines: Line[]) => effectivePoints(file(...lines)).svs[0]?.sv ?? 1;

  it('reads SV like lazer', () => {
    expect(svAt0(['g', 0, -50])).toBe(2); // 100/50
    expect(svAt0(['g', 0, -200])).toBe(0.5);
    expect(svAt0(['g', 0, NaN])).toBe(1);
    expect(svAt0(['g', 0, 0])).toBe(1);
    expect(svAt0(['g', 0, 500])).toBe(1);
    expect(svAt0(['g', 0, -5])).toBe(10); // 20 -> 10
    expect(svAt0(['g', 0, -1e6])).toBe(0.01); // 0.0001 -> 0.01
  });

  it('red and green lines at one time', () => {
    expect(svAt0(['r', 0, 500], ['g', 0, -50])).toBe(2);
    expect(svAt0(['g', 0, -50], ['r', 0, 500])).toBe(2); // green wins in either order
    expect(svAt0(['g', 0, -50], ['g', 0, -25], ['r', 0, 500])).toBe(4); // the last green one
    expect(svAt0(['r', 0, 500])).toBe(1);
    expect(effectivePoints(file(['r', 0, 500], ['r', 0, 250])).reds).toMatchObject([{ beatLength: 500 }]);
  });

  it('extreme red lines', () => {
    expect(effectivePoints(file(['r', 0, 0])).reds[0]!.beatLength).toBe(6);
    expect(effectivePoints(file(['r', 0, 1e9])).reds[0]!.beatLength).toBe(60000);
    // a negative red line: shortest beat, and the value counts as SV too
    const neg = effectivePoints(file(['r', 0, -50]));
    expect([neg.reds[0]!.beatLength, neg.svs[0]!.sv]).toEqual([6, 2]);
    // NaN on a red line, or numbers out of range: the line does nothing
    expect(effectivePoints(file(['r', 0, NaN], ['r', 5, Infinity], ['r', NaN, 500], ['r', 1e10, 500]))).toEqual({ reds: [], svs: [] });
  });

  it('does not depend on the order of the array, only on the lines and times', () => {
    const p = file(['r', 0, 500], ['g', 0, -50], ['g', 1000, -200], ['r', 2000, 400]);
    expect(effectivePoints([...p].reverse())).toEqual(effectivePoints(p));
  });
});

describe('most common beat length', () => {
  const common = (last: number | null, ...lines: Line[]) => mostCommonBeatLength(effectivePoints(file(...lines)).reds, last);

  it('adds up the time of equal beats', () => {
    // 500: 0-1000 and 3000-4500 = 2500;  400: 1000-3000 = 2000
    expect(common(4500, ['r', 0, 500], ['r', 1000, 400], ['r', 3000, 500])).toBe(500);
  });
  it('depends on the last note', () => {
    // 500: 0-2000. 400: 2000-last. last 3999 -> 1999 < 2000; last 4001 -> 2001
    expect(common(3999, ['r', 0, 500], ['r', 2000, 400])).toBe(500);
    expect(common(4000, ['r', 0, 500], ['r', 2000, 400])).toBe(500); // a tie: the first
    expect(common(4001, ['r', 0, 500], ['r', 2000, 400])).toBe(400);
  });
  it('counts the first red line from 0', () => {
    // 500 from 0 (not 1500) to 2000 = 2000;  400: 2000-3500 = 1500
    expect(common(3500, ['r', 1500, 500], ['r', 2000, 400])).toBe(500);
    // 500 from 0 (not -5000) to 1000 = 1000;  400: 1000-2500 = 1500
    expect(common(2500, ['r', -5000, 500], ['r', 1000, 400])).toBe(400);
  });
  it('leaves out red lines after the last note, but not the end of the one before', () => {
    // last 1500. 500: 0-1000 = 1000. 400: 1000-9000 = 8000 (up to the next red line). 300: 9000-20000, but starts too late: 0.
    expect(common(1500, ['r', 0, 500], ['r', 1000, 400], ['r', 9000, 300], ['r', 20000, 500])).toBe(400);
  });
  it('groups by a thousandth of a ms', () => {
    // 333.3331 and 333.3334 are both 333.333: 700 + 700 = 1400 > 1000
    expect(common(2400, ['r', 0, 333.3331], ['r', 700, 500], ['r', 1700, 333.3334])).toBe(333.3331); // but no shorter than the shortest
  });
  it('without notes or red lines', () => {
    expect(common(null, ['r', 0, 500], ['r', 2000, 400])).toBe(500); // up to the last red line
    expect(common(null)).toBe(1000);
    expect(common(5000)).toBe(1000);
  });
});

describe('positions', () => {
  it('a hand-made table: SV, a BPM change, a red line that resets SV', () => {
    // last note 8000. Beats: 500 for 0-4000 and 6000-8000 = 6000 ms, 250 for 4000-6000 = 2000 ms -> common 500.
    //  from   SV    beat  speed = SV*500/beat   length*speed   position at its start
    //  0      1     500   1                     1000           0
    //  1000   2     500   2                     1000*2=2000    1000
    //  2000   0.5   500   0.5                   2000*0.5=1000  3000
    //  4000   1(r)  250   2                     1000*2=2000    4000
    //  5000   0.25  250   0.5                   1000*0.5=500   6000
    //  6000   1(r)  500   1                     ...            6500
    const m = new ScrollModel(
      file(['r', 0, 500], ['g', 1000, sv(2)], ['g', 2000, sv(0.5)], ['r', 4000, 250], ['g', 5000, sv(0.25)], ['r', 6000, 500]),
      8000,
    );
    expect(m.commonBeatLength).toBe(500);
    const table: [number, number, number][] = [
      // time, speed, position
      [-500, 1, -500],
      [0, 1, 0],
      [999, 1, 999],
      [1000, 2, 1000],
      [1500, 2, 2000],
      [2000, 0.5, 3000],
      [3000, 0.5, 3500],
      [4000, 2, 4000],
      [4500, 2, 5000],
      [5000, 0.5, 6000],
      [6000, 1, 6500],
      [8000, 1, 8500],
      [9000, 1, 9500],
    ];
    for (const [time, speed, position] of table) {
      expect(m.speedAt(time)).toBe(speed);
      expect(m.positionAt(time)).toBe(position);
      expect(m.timeAt(position)).toBe(time);
    }
    // a long note 1500-4500 is 5000 - 2000 = 3000 long
    expect(m.positionAt(4500) - m.positionAt(1500)).toBe(3000);
  });

  it('ignores points after the last note, so an added note can change things', () => {
    // last 3000: 500 for 0-2000 vs 250 for 2000-3000 -> common 500; the green line at 5000 is not used
    const p = file(['r', 0, 500], ['r', 2000, 250], ['g', 5000, sv(4)]);
    const short = new ScrollModel(p, 3000);
    expect([short.speedAt(0), short.speedAt(2500), short.speedAt(6000)]).toEqual([1, 2, 2]);
    // last 9000: 250 rules for 7000 ms -> common 250: everything halves, and SV 4 counts
    const long = new ScrollModel(p, 9000);
    expect([long.speedAt(0), long.speedAt(2500), long.speedAt(6000)]).toEqual([0.5, 1, 4]);
    // a point exactly at the last note still counts
    expect(new ScrollModel(p, 5000).speedAt(5000)).toBe(4);
  });

  it('a green line before the first red line runs on a 1000 ms beat', () => {
    // common 500: speed = 4 * 500/1000 up to 1000, then 1
    const m = new ScrollModel(file(['g', 0, sv(4)], ['r', 1000, 500]), 5000);
    expect([m.speedAt(-1), m.speedAt(0), m.speedAt(1000)]).toEqual([2, 2, 1]);
  });

  it('a chart without points runs at 1', () => {
    const m = new ScrollModel([], 1000);
    expect([m.positionAt(-3), m.positionAt(700), m.timeAt(700)]).toEqual([-3, 700, 700]);
  });

  it('time range of a scroll speed', () => {
    expect(scrollTimeRange(1)).toBe(11485);
    expect(scrollTimeRange(25)).toBe(459.4); // 11485/25
  });
});

describe('what is on screen', () => {
  it('normal, slow and stopped parts', () => {
    // speed 1 to 1000; 0.01 to 2000 (position 1000 -> 1010); 10 to 2100 (-> 2010); then 1
    const m = new ScrollModel(file(['r', 0, 500], ['g', 1000, sv(0.01)], ['g', 2000, sv(10)], ['g', 2100, -100]), 10000);
    const see = (now: number, ahead: number, behind: number) => {
      const r = m.visibleRange(now, ahead, behind);
      return [r.from, r.to].map(x => Math.round(x * 1000) / 1000);
    };
    expect(see(500, 400, 100)).toEqual([400, 900]);
    // at 1500 the position is 1005. 5 ahead = 1010 = time 2000. 505 ahead = 1510 = 2000 + 500/10 = 2050.
    expect(see(1500, 5, 5)).toEqual([1000, 2000]);
    expect(see(1500, 505, 105)).toEqual([900, 2050]);
    // during the jump, 2050 (1510): 1000 ahead = 2510 = 2100 + 500; 600 behind = 910 = time 910
    expect(see(2050, 1000, 600)).toEqual([910, 2600]);
  });

  it('agrees with a check of every time, also for teleports and near stops', () => {
    // red lines of 60000 ms (stop) and 6 ms (teleport) with SV limits: speeds from 0.01*500/60000 to 10*500/6
    let seed = 7;
    const rnd = () => (seed = (seed * 48271) % 2147483647) / 2147483647;
    for (let round = 0; round < 40; round++) {
      const lines: Line[] = [['r', 0, 500]];
      for (let t = 100; t < 5000; t += Math.floor(rnd() * 200)) {
        const k = rnd();
        lines.push(k < 0.2 ? ['r', t, 60000] : k < 0.4 ? ['r', t, 6] : k < 0.6 ? ['r', t, 500] : ['g', t, sv(0.01 * 1000 ** rnd())]);
      }
      const m = new ScrollModel(file(...lines), 6000);
      for (let i = 1; i < m.positions.length; i++) expect(m.positions[i]!).toBeGreaterThanOrEqual(m.positions[i - 1]!);
      for (let k = 0; k < 10; k++) {
        const now = rnd() * 6000;
        const ahead = 1000 * rnd();
        const { from, to } = m.visibleRange(now, ahead, 100);
        const p = m.positionAt(now);
        for (let t = -200; t < 7000; t += 7) {
          const d = m.positionAt(t) - p;
          const hair = 1e-6 * (1 + Math.abs(p));
          if (d >= -100 && d <= ahead) expect(t >= from && t <= to).toBe(true);
          if (d < -100 - hair || d > ahead + hair) expect(t >= from && t <= to).toBe(false);
        }
      }
    }
  });
});

describe('cache', () => {
  it('rebuilds only when the points or the last note change', () => {
    const c = new ScrollCache();
    const p = file(['r', 0, 500]);
    const a = c.get(p, 1000);
    expect(c.get(p, 1000)).toBe(a);
    const b = c.get(p, 1001);
    expect(b).not.toBe(a);
    expect(c.get(file(['r', 0, 500]), 1001)).not.toBe(b);
  });
  it('last note time counts long notes to their end', () => {
    const n = (id: number, time: number, end: number | null) => ({ id, col: 0, time, end, line: null });
    expect(lastNoteTime([n(0, 100, 900), n(1, 500, null)])).toBe(900);
    expect(lastNoteTime([])).toBeNull();
  });
});
