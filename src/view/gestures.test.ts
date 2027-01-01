import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ChartDoc, SnapGrid } from '../core/time';
import type { Note } from '../core/types';
import { EDIT } from '../data/config';
import { EditView } from './edit-view';
import { Gestures } from './gestures';

function setup(notes: Omit<Note, 'id' | 'line'>[] = [], writable = true, beatLength = 400) {
  const points = [{ time: 0, beatLength, meter: 4, uninherited: true, line: 0 }];
  const doc = new ChartDoc({ keys: 7, points, notes: notes.map((n, id) => ({ ...n, id, line: id + 10 })) });
  const v = new EditView(doc, new SnapGrid(points), beatLength, 0, 60_000);
  v.resize(384, 514);
  v.jump(8000);
  const heard: string[] = [];
  const g = new Gestures(v, writable, {
    sound: n => heard.push(n), buzz: () => {}, redraw: () => {}, edited: () => {}, refused: () => heard.push('refused'), zoomed: () => heard.push('zoomed'),
  });
  const at = new Map<number, [number, number]>();
  const x = (lane: number): number => (lane + 0.5) * v.laneW;
  /** where a thumb lands that aims at this time */
  const y = (time: number): number => v.yOf(time) + EDIT.touchFixPx;
  const t = (): number => performance.now();
  return {
    v, g, heard, x, y,
    notes: () => doc.notes.sorted.map(n => `${n.col}:${n.time}${n.end === null ? '' : `-${n.end}`}`),
    doc,
    undo: () => doc.undo(),
    redo: () => doc.redo(),
    lines: () => doc.notes.sorted.map(n => n.line),
    down: (id: number, px: number, py: number) => (at.set(id, [px, py]), g.down({ id, x: px, y: py, t: t() })),
    move: (id: number, px: number, py: number) => (at.set(id, [px, py]), g.move({ id, x: px, y: py, t: t() })),
    by: (id: number, dx: number, dy: number) => {
      const [px, py] = at.get(id)!;
      at.set(id, [px + dx, py + dy]);
      g.move({ id, x: px + dx, y: py + dy, t: t() });
    },
    up: (id: number) => g.up(id, t()),
    wait: (ms: number) => vi.advanceTimersByTime(ms),
    /** lets the view come to rest */
    rest: () => {
      for (let i = 0; i < 300 && v.advance(1 / 60); i++) vi.advanceTimersByTime(16);
    },
  };
}
type S = ReturnType<typeof setup>;

beforeEach(() => {
  vi.useFakeTimers();
  vi.advanceTimersByTime(1000);
});
afterEach(() => {
  vi.useRealTimers();
});

describe('the key count changes under a finger', () => {
  it('a finger on a lane that is gone writes nothing', () => {
    const s = setup();
    s.doc.setKeys(10);
    s.down(1, s.x(9), s.y(8000));
    s.doc.setKeys(7);
    s.wait(40);
    s.up(1);
    expect([s.notes(), s.doc.keys]).toEqual([[], 7]);
    s.down(1, s.x(6), s.y(8000));
    s.wait(40);
    s.up(1);
    expect(s.notes()).toEqual(['6:8000']);
  });
});

describe('chords have one time', () => {
  // beats of 1000/3 ms: beat 25 is at 8333.33, beat 26 at 8666.67. Lazer's editor writes 8667, others 8666.
  const beat = 1000 / 3;
  const chart = (...notes: [col: number, time: number, end?: number][]): S => setup(notes.map(([col, time, end]) => ({ col, time, end: end ?? null })), true, beat);
  const tap = (s: S, col: number, time: number): void => void (s.down(1, s.x(col), s.y(time)), s.wait(40), s.up(1));

  it('alone: the rest of the ms is cut off', () => {
    const s = chart();
    tap(s, 2, 8666.7);
    expect(s.notes()).toEqual(['2:8666']);
  });
  it('a head in any lane decides', () => {
    const s = chart([0, 8667]);
    tap(s, 2, 8666.7);
    tap(s, 6, 8666.7);
    expect(s.notes()).toEqual(['0:8667', '2:8667', '6:8667']);
  });
  it('the end of a long note decides too', () => {
    const s = chart([0, 8333, 8667]);
    tap(s, 2, 8666.7);
    expect(s.notes()).toEqual(['0:8333-8667', '2:8667']);
  });
  it('of several the nearest one', () => {
    const s = chart([0, 8665], [1, 8667], [5, 8666]);
    tap(s, 2, 8666.7);
    expect(s.notes()).toContain('2:8667');
  });
  it('one that is further away than rounding explains is left alone, on a line of another snap or not', () => {
    for (const away of [8640, 8669, 8708]) { // off every line, 2.33 ms off, 1/8 after beat 26 (8708.33)
      const s = chart([1, away]);
      tap(s, 2, 8666.7);
      expect(s.notes()).toContain('2:8666');
      expect(s.notes()).toContain(`1:${away}`);
    }
  });
  it('head and end of a long note', () => {
    const s = chart([0, 8167], [1, 8501]); // beats 24.5 (8166.67) and 25.5 (8500)
    s.down(1, s.x(3), s.y(8166.7)); s.wait(EDIT.holdWaitMs + 20);
    for (let i = 1; i <= 8; i++) s.move(1, s.x(3), s.y(8166.7 + (i * 333.3) / 8));
    s.up(1);
    expect(s.notes()).toEqual(['0:8167', '3:8167-8501', '1:8501']);
    s.undo();
    expect(s.notes()).toEqual(['0:8167', '1:8501']);
    s.redo();
    expect(s.notes()).toEqual(['0:8167', '3:8167-8501', '1:8501']);
  });
  it('taken away and put back, it has its old time and its line', () => {
    const s = chart([0, 8667], [1, 9333]);
    tap(s, 0, 8666.7);
    expect(s.notes()).toEqual(['1:9333']);
    tap(s, 0, 8666.7);
    expect(s.notes()).toEqual(['0:8667', '1:9333']);
    expect(s.lines()).toEqual([10, 11]);
  });
});

describe('taps', () => {
  it('writes, deletes, and undoes one finger at a time', () => {
    const s = setup();
    s.down(1, s.x(2), s.y(8200)); s.wait(50); s.up(1);
    s.down(1, s.x(5), s.y(8300)); s.down(2, s.x(0), s.y(8300)); s.wait(40); s.up(2); s.up(1);
    expect(s.notes()).toEqual(['2:8200', '0:8300', '5:8300']);
    s.down(1, s.x(2), s.y(8230)); s.wait(50); s.up(1);
    expect(s.notes()).toEqual(['0:8300', '5:8300']);
    s.undo(); s.undo();
    expect(s.notes()).toEqual(['2:8200', '0:8300']);
  });
  it('reads the row 5 px above the touch', () => {
    const s = setup();
    const edge = s.v.yOf(8150); // the border between the rows of 8100 and 8200
    s.down(1, s.x(1), edge + 4); s.wait(40); s.up(1);
    s.down(1, s.x(3), edge + 6); s.wait(40); s.up(1);
    expect(s.notes()).toEqual(['3:8100', '1:8200']);
  });
  it('a smeared tap writes, 16 px is a scroll', () => {
    const s = setup();
    s.down(1, s.x(2), s.y(8200)); s.by(1, 1, 8); s.by(1, 0, 5); s.wait(40); s.up(1); s.rest();
    expect(s.notes()).toEqual(['2:8200']);
    expect(s.v.line).toBe(8000);
    s.down(1, s.x(4), s.y(8200)); s.by(1, 0, 9); s.wait(16); s.by(1, 0, 40); s.wait(120); s.up(1); s.rest();
    expect(s.notes()).toEqual(['2:8200']);
    expect(s.v.line).toBe(8100);
  });
  it('view-only charts scroll but refuse to write', () => {
    const s = setup([], false);
    s.down(1, s.x(2), s.y(8200)); s.wait(300); s.by(1, 0, -5); s.up(1);
    expect(s.notes()).toEqual([]);
    expect(s.heard).toEqual(['refused']);
    s.down(1, s.x(2), s.y(8200)); s.by(1, 0, 60); s.wait(120); s.up(1); s.rest();
    expect(s.v.line).toBeGreaterThan(8000);
  });
});

describe('long notes', () => {
  const long = (s: S): void => {
    s.down(1, s.x(3), s.y(8100)); s.wait(EDIT.holdWaitMs + 5);
    for (let i = 0; i < 10; i++) { s.by(1, 0, -13.7); s.wait(12); }
  };
  it('press, wait, drag up: one undo step', () => {
    const s = setup();
    long(s); s.wait(100); s.up(1);
    expect(s.notes()).toEqual(['3:8100-8400']);
    s.undo();
    expect(s.notes()).toEqual([]);
  });
  it('is not disturbed by a gripping second finger however far apart they get', () => {
    const s = setup();
    s.down(2, s.x(6), s.y(8000)); s.wait(EDIT.pinchTogetherMs + 10);
    long(s); s.by(2, 0, 60); s.by(2, 0, 60);
    s.up(2); s.wait(100); s.up(1);
    expect(s.v.ppb).toBe(EDIT.zoom.start);
    expect(s.notes()).toContain('3:8100-8400');
  });
  it('the other thumb may tap at the same moment', () => {
    const s = setup();
    s.down(2, s.x(6), s.y(8100)); s.wait(10); s.down(1, s.x(3), s.y(8100)); s.wait(60); s.up(2); s.wait(150);
    for (let i = 0; i < 10; i++) { s.by(1, 0, -13.7); s.wait(12); }
    s.wait(100); s.up(1);
    expect(s.notes()).toEqual(['3:8100-8400', '6:8100']);
  });
  it('both thumbs can drag one, side by side', () => {
    const s = setup();
    s.down(1, s.x(1), s.y(8100)); s.wait(20); s.down(2, s.x(5), s.y(8100)); s.wait(EDIT.holdWaitMs + 5);
    for (let i = 0; i < 10; i++) { s.by(1, 0, -13.7); s.wait(6); s.by(2, 0, -13.7); s.wait(6); }
    s.wait(100); s.up(1); s.up(2);
    expect(s.notes()).toEqual(['1:8100-8400', '5:8100-8400']);
    expect(s.v.ppb).toBe(EDIT.zoom.start);
  });
  it('stops before the next note', () => {
    const s = setup([{ col: 3, time: 8300, end: null }]);
    long(s); s.wait(100); s.up(1);
    expect(s.notes()).toEqual(['3:8100-8200', '3:8300']);
  });
  it('the top edge moves the chart one row per step', () => {
    const s = setup();
    s.down(1, s.x(3), s.y(8100)); s.wait(210); s.by(1, 0, -20);
    s.move(1, s.x(3), 10);
    const before = s.g.fingers.get(1)!.stretch!.rows;
    for (let i = 0; i < 70; i++) { s.wait(16); s.g.tick(); s.v.advance(0.016); }
    expect(s.g.fingers.get(1)!.stretch!.rows).toBe(before + 3); // at 250, 650 and 1050 ms
    s.wait(110); s.up(1);
    expect(s.v.line).toBe(8300);
  });
});

describe('pinch', () => {
  const out = (s: S, steps = 10): void => {
    for (let i = 0; i < steps; i++) { s.by(1, 0, -6); s.by(2, 0, 6); s.wait(12); }
  };
  it('zooms, keeps the beat under the fingers, writes nothing', () => {
    const s = setup([{ col: 1, time: 8800, end: null }]);
    s.down(1, s.x(1), s.y(8800)); s.wait(60); s.down(2, s.x(5), s.y(8300));
    const mid = (s.v.yOf(8800) + s.v.yOf(8300)) / 2 + EDIT.touchFixPx;
    const time = s.v.timeAtY(mid);
    out(s, 5);
    expect(s.g.pinch).not.toBeNull();
    s.wait(EDIT.pinchEaseMs); s.g.tick();
    for (let i = 0; i < 10; i++) { s.by(1, 3, -5); s.by(2, 3, 9); expect(s.v.timeAtY(mid + (i + 1) * 2)).toBeCloseTo(time, 6); }
    expect(s.v.ppb).toBeGreaterThan(EDIT.zoom.start * 1.2);
    s.up(1); s.wait(60); s.up(2); s.rest();
    expect(s.notes()).toEqual(['1:8800']);
    expect(s.v.line % 100).toBe(0);
    expect(s.heard).toContain('zoomed');
  });
  it('the finger left on the glass scrolls, never writes', () => {
    const s = setup();
    s.down(1, s.x(1), s.y(8800)); s.down(2, s.x(5), s.y(8300)); out(s);
    s.up(2); s.wait(300);
    const line = s.v.line;
    s.by(1, 0, 30); s.by(1, 0, 30); s.wait(120); s.up(1); s.rest();
    expect(s.v.line).toBeGreaterThan(line);
    s.down(1, s.x(1), 200); s.down(2, s.x(5), 300); out(s); s.up(2); s.wait(30); s.up(1);
    expect(s.notes()).toEqual([]);
  });
  it('works with one still thumb when both land together', () => {
    const s = setup();
    s.down(1, s.x(1), 200); s.wait(80); s.down(2, s.x(5), 330);
    for (let i = 0; i < 12; i++) { s.by(2, 0, 8); s.wait(12); }
    expect(s.g.counts.pinches).toBe(1);
    s.up(1); s.up(2);
    expect(s.notes()).toEqual([]);
  });
  it('a thumb that grips the phone while the other one scrolls is no pinch', () => {
    const s = setup();
    s.down(1, s.x(0), 460); s.wait(900); s.down(2, s.x(5), 150);
    for (let i = 0; i < 12; i++) { s.by(2, 0, 12); s.wait(12); }
    expect(s.g.counts).toMatchObject({ pinches: 0, scrolls: 1 });
    s.wait(120); s.up(2); s.up(1); s.rest();
    expect(s.v.ppb).toBe(EDIT.zoom.start);
    expect(s.v.line).toBeGreaterThan(8000);
    expect(s.notes()).toEqual([]);
  });
  it('chords with overlapping, smearing thumbs do not zoom', () => {
    const s = setup();
    for (let k = 0; k < 6; k++) {
      const time = 8100 + k * 100;
      s.down(1, s.x(k % 3), s.y(time)); s.wait(15); s.down(2, s.x(4 + (k % 3)), s.y(time));
      s.by(1, -6, 8); s.by(2, 6, -8); s.wait(30); s.up(1); s.wait(10); s.up(2);
    }
    expect(s.v.ppb).toBe(EDIT.zoom.start);
    expect(s.g.counts.pinches).toBe(0);
    expect(s.notes()).toHaveLength(12);
  });
  it("one thumb's scroll keeps the other thumb's fresh tap", () => {
    const s = setup();
    s.down(1, s.x(0), s.y(8300)); s.wait(20); s.down(2, s.x(5), s.y(8500));
    for (let i = 0; i < 4; i++) s.by(2, 0, 8);
    s.up(1); s.wait(150); s.up(2); s.rest();
    expect(s.notes()).toEqual(['0:8300']);
    expect(s.g.counts).toMatchObject({ keptTaps: 1, pinches: 0 });
  });
  it('stops at the limits and turns back at once', () => {
    const s = setup();
    s.down(1, s.x(1), 100); s.down(2, s.x(5), 400);
    for (let i = 0; i < 60; i++) { s.by(1, 0, -40); s.by(2, 0, 40); s.wait(8); }
    expect(s.v.ppb).toBe(EDIT.zoom.max);
    s.by(1, 0, 200);
    expect(s.v.ppb).toBeLessThan(EDIT.zoom.max);
  });
  /** two fingers from [x, y] to [x, y] in so many ms, after a rest */
  const slowly = (s: S, from: [number, number, number, number], to: [number, number, number, number], ms: number, rest = 0): void => {
    s.down(1, from[0], from[1]); s.wait(8); s.down(2, from[2], from[3]); s.wait(rest);
    const steps = Math.round(ms / 16);
    for (let i = 1; i <= steps; i++) {
      const at = from.map((v, k) => v + ((to[k]! - v) * i) / steps) as typeof from;
      s.move(1, at[0], at[1]); s.move(2, at[2], at[3]); s.wait(16); s.g.tick();
    }
    s.up(1); s.wait(30); s.up(2); s.rest();
  };
  const span = (p: number[]): number => Math.hypot(p[0]! - p[2]!, p[1]! - p[3]!);
  it.each([
    ['both fingers, apart', [110, 320, 270, 250], [110, 370, 270, 200]],
    ['both fingers, together', [110, 430, 270, 150], [110, 380, 270, 200]],
    ['only the lower one, together', [110, 430, 270, 150], [110, 330, 270, 150]],
    ['only the lower one, apart', [110, 320, 270, 250], [110, 420, 270, 250]],
    ['only the upper one, apart', [110, 320, 270, 250], [110, 320, 270, 150]],
    ['only the upper one, together', [110, 430, 270, 150], [110, 430, 270, 250]],
    ['sideways', [150, 300, 230, 300], [80, 303, 320, 297]],
  ] as [string, [number, number, number, number], [number, number, number, number]][])('however slow, it zooms by as much as the fingers and writes nothing: %s', (_, from, to) => {
    for (const ms of [200, 500, 800, 1200, 2500])
      for (const rest of [0, 250, 700]) {
        const s = setup([{ col: 4, time: 8600, end: null }, { col: 2, time: 8200, end: 8400 }]);
        slowly(s, from, to, ms, rest);
        expect(s.notes(), `${ms} ms after ${rest}`).toEqual(['2:8200-8400', '4:8600']);
        expect(s.v.ppb / EDIT.zoom.start, `${ms} ms after ${rest}`).toBeCloseTo(span(to) / span(from), 5);
        expect(s.heard).not.toContain('err');
      }
  });
  it('fingers that move a little and lift without having become clear write nothing', () => {
    const s = setup();
    slowly(s, [110, 320, 270, 250], [110, 326, 270, 236], 400, 250);
    expect(s.notes()).toEqual([]);
    expect(s.v.ppb).toBe(EDIT.zoom.start);
  });
  it('at 0.5x it sets the zoom of that rate, up to the limits of that rate', () => {
    const s = setup();
    s.v.rate = 50;
    const near: [number, number, number, number] = [110, 290, 270, 250];
    const far: [number, number, number, number] = [110, 330, 270, 190];
    slowly(s, near, far, 300);
    expect(s.v.ppb / (EDIT.zoom.start * 2)).toBeCloseTo(span(far) / span(near), 5);
    expect(s.v.base).toBe(s.v.ppb / 2);
    const shown = s.v.base;
    s.v.rate = 100;
    expect(s.v.ppb).toBe(shown);
    s.v.rate = 50;
    for (let i = 0; i < 12; i++) slowly(s, near, far, 130);
    expect(s.v.ppb).toBe(EDIT.zoom.max * 2);
    for (let i = 0; i < 20; i++) slowly(s, far, near, 130);
    expect(s.v.ppb).toBe(EDIT.zoom.min);
    // 1.00x shows it half as large; a pinch there goes on without a jump
    s.v.rate = 100;
    expect(s.v.ppb).toBe(22);
    slowly(s, far, near, 300);
    expect(s.v.ppb).toBe(22);
    slowly(s, near, far, 300);
    expect(s.v.ppb / 22).toBeCloseTo(span(far) / span(near), 5);
    expect(s.notes()).toEqual([]);
  });
  it('50 times out and in again: the zoom and the place are the same', () => {
    let seed = 11;
    const r = (): number => ((seed = (seed * 48271) % 2147483647) % 80) / 10 - 4;
    const s = setup();
    for (let i = 0; i < 50; i++) {
      const near: [number, number, number, number] = [90 + r(), 320 + r(), 290 + r(), 220 + r()];
      const far: [number, number, number, number] = [70 + r(), 410 + r(), 310 + r(), 130 + r()];
      slowly(s, near, far, 130); slowly(s, far, near, 130);
    }
    expect(s.v.ppb / EDIT.zoom.start).toBeCloseTo(1, 2);
    expect(Math.abs(s.v.line - 8000)).toBeLessThanOrEqual(400);
    expect(s.notes()).toEqual([]);
  });
  it('works on view-only charts, also with one thumb still', () => {
    for (const to of [[100, 320, 290, 130], [80, 400, 290, 160]] as [number, number, number, number][]) {
      const s = setup([], false);
      slowly(s, [100, 320, 280, 250], to, 300);
      expect(s.v.ppb / EDIT.zoom.start).toBeCloseTo(span(to) / span([100, 320, 280, 250]), 5);
      expect(s.heard).not.toContain('refused');
    }
  });
  it('2,000 random two-finger zooms never write or delete', () => {
    let seed = 5;
    const r = (n: number): number => (seed = (seed * 48271) % 2147483647) % n;
    const s = setup(Array.from({ length: 40 }, (_, i) => ({ col: i % 7, time: 7000 + i * 100, end: null })));
    const before = s.notes().join();
    for (let k = 0; k < 2000; k++) {
      const [ax, ay, bx, by] = [r(180), 60 + r(400), 200 + r(180), 60 + r(400)];
      const d0 = Math.hypot(ax - bx, ay - by);
      s.down(1, ax, ay); s.wait(r(200)); s.down(2, bx, by);
      const [ux, uy] = [(bx - ax) / d0, (by - ay) / d0];
      const dir = d0 > 150 && r(2) ? -1 : 1;
      for (let i = 0; i < 4; i++) { s.by(1, -ux * 6 * dir, -uy * 6 * dir); s.by(2, ux * 6 * dir, uy * 6 * dir); s.wait(r(20)); }
      s.up(1 + r(2)); s.wait(r(100)); s.up(1); s.up(2); s.rest();
    }
    expect(s.notes().join()).toBe(before);
    expect(s.g.counts.pinches).toBe(2000);
  });
});
