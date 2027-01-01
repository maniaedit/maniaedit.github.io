import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ChartDoc, SnapGrid } from '../core/time';
import type { Note } from '../core/types';
import { EDIT } from '../data/config';
import { EditView } from './edit-view';
import { Gestures } from './gestures';

type N = [col: number, time: number, end?: number];
function setup(notes: N[] = [], keys = 7) {
  const points = [{ time: 0, beatLength: 400, meter: 4, uninherited: true, line: 0 }];
  const doc = new ChartDoc({ keys, points, notes: notes.map(([col, time, end], id): Note => ({ id, col, time, end: end ?? null, line: id })) });
  const v = new EditView(doc, new SnapGrid(points), 400, 0, 60_000);
  v.resize(384, 474);
  v.jump(8000);
  let edits = 0;
  const g = new Gestures(v, true, { sound: () => {}, buzz: () => {}, redraw: () => {}, edited: () => edits++, refused: () => edits++, zoomed: () => {} });
  const s = g.select;
  s.turn(true);
  const at = new Map<number, [number, number]>();
  const t = (): number => performance.now();
  const put = (id: number, px: number, py: number) => at.set(id, [px, py]);
  const frame = (ms = 16): boolean => {
    vi.advanceTimersByTime(ms);
    const busy = g.tick();
    return v.advance(ms / 1000) || busy;
  };
  return {
    v, g, s, doc, frame,
    edits: () => edits,
    x: (lane: number): number => (lane + 0.5) * v.laneW,
    y: (time: number): number => v.yOf(time) + EDIT.touchFixPx,
    down: (id: number, px: number, py: number) => (put(id, px, py), g.down({ id, x: px, y: py, t: t() })),
    move: (id: number, px: number, py: number) => (put(id, px, py), g.move({ id, x: px, y: py, t: t() })),
    by: (id: number, dx: number, dy: number) => {
      const [px, py] = at.get(id)!;
      put(id, px + dx, py + dy);
      g.move({ id, x: px + dx, y: py + dy, t: t() });
    },
    up: (id: number) => g.up(id, t()),
    wait: (ms: number) => vi.advanceTimersByTime(ms),
    /** lanes and first and last row of what is selected */
    sel: () => s.cells && [s.cells.left, s.cells.right, s.cells.low.time, s.cells.high.time],
    ghost: () => s.ghost && [s.ghost.lane, s.ghost.beat],
    notes: () => doc.notes.sorted.map(n => `${n.col}:${n.time}${n.end === null ? '' : `-${n.end}`}`),
  };
}
type S = ReturnType<typeof setup>;
/** Hold, then from cell to cell. */
function drag(s: S, a: [number, number], b: [number, number], lift = true): void {
  s.down(1, s.x(a[0]), s.y(a[1]));
  s.wait(EDIT.holdWaitMs + 10);
  for (let i = 1; i <= 8; i++) {
    s.move(1, s.x(a[0]) + ((s.x(b[0]) - s.x(a[0])) * i) / 8, s.y(a[1]) + ((s.y(b[1]) - s.y(a[1])) * i) / 8);
    s.wait(50);
  }
  if (lift) s.up(1);
}
const tap = (s: S, lane: number, time: number): void => void (s.down(1, s.x(lane), s.y(time)), s.wait(40), s.up(1));

beforeEach(() => {
  vi.useFakeTimers();
  vi.advanceTimersByTime(1000);
});
afterEach(() => {
  vi.useRealTimers();
});

describe('one finger selects', () => {
  it('from the cell it landed in to the one it is on, any way round, and writes nothing', () => {
    for (const [a, b] of [[[1, 8000], [4, 8600]], [[4, 8600], [1, 8000]], [[1, 8600], [4, 8000]], [[4, 8000], [1, 8600]]] as [[number, number], [number, number]][]) {
      const s = setup([[2, 8100]]);
      drag(s, a, b);
      expect(s.sel()).toEqual([1, 4, 8000, 8600]);
      expect([s.notes(), s.edits(), s.v.view]).toEqual([['2:8100'], 0, 8000]);
    }
  });
  it('a tap selects one cell, also a smeared one; a thumb that rests does nothing when it lifts', () => {
    const s = setup();
    tap(s, 3, 8200);
    expect(s.sel()).toEqual([3, 3, 8200, 8200]);
    s.down(1, s.x(5), s.y(8300));
    s.by(1, 3, 14);
    expect(s.s.dragging).toBe(false);
    s.up(1);
    while (s.frame());
    expect([s.sel(), s.v.view]).toEqual([[5, 5, 8300, 8300], 8000]);
    s.down(1, s.x(0), s.y(8300));
    s.wait(EDIT.dropMs + 10);
    s.up(1);
    expect(s.sel()).toEqual([5, 5, 8300, 8300]);
  });
  it('the cell is selected at once when the hold is complete, and stays when the finger lifts, also with something copied', () => {
    const s = setup([[0, 8000], [1, 8100], [4, 8200]]);
    drag(s, [0, 8000], [1, 8100]);
    s.s.copy();
    const was = [s.sel(), s.ghost()];
    s.down(1, s.x(4), s.y(8200));
    s.wait(EDIT.holdWaitMs - 10);
    expect([s.sel(), s.ghost()]).toEqual(was);
    s.wait(20);
    expect([s.sel(), s.ghost(), s.s.dragging]).toEqual([[4, 4, 8200, 8200], null, false]);
    s.by(1, 4, -4); // not moved
    s.wait(300);
    s.up(1);
    expect([s.sel(), s.ghost(), s.s.can.copy, s.edits()]).toEqual([[4, 4, 8200, 8200], null, true, 0]);
  });
  it('a hold that only rests, is taken away, or gives way to the other thumb brings back what was there', () => {
    const ends: ((s: S) => void)[] = [
      s => s.wait(EDIT.dropMs),
      s => s.g.up(1, performance.now(), true),
      s => s.g.cancelAll(),
      s => { // the other thumb scrolls
        s.down(2, 300, 200);
        for (let i = 0; i < 8; i++) s.by(2, 0, 10);
      },
    ];
    for (const copied of [false, true])
      for (const end of ends) {
        const s = setup([[0, 8000], [1, 8100]]);
        drag(s, [0, 8000], [1, 8100]);
        if (copied) s.s.copy();
        const was = [s.sel(), s.ghost()];
        s.down(1, s.x(4), s.y(8200));
        s.wait(300);
        expect(s.sel()).toEqual([4, 4, 8200, 8200]);
        end(s);
        expect([s.sel(), s.ghost()]).toEqual(was);
        s.up(1);
        s.up(2);
        expect([s.sel(), s.ghost()]).toEqual(was);
      }
  });
  it('a finger the phone takes away leaves what it has drawn, and is no tap', () => {
    const s = setup();
    drag(s, [1, 8000], [2, 8200], false);
    s.g.up(1, performance.now(), true);
    expect([s.sel(), s.s.dragging]).toEqual([[1, 2, 8000, 8200], false]);
    drag(s, [4, 8300], [5, 8500], false);
    s.g.cancelAll();
    expect([s.sel(), s.s.dragging]).toEqual([[4, 5, 8300, 8500], false]);
    for (const roll of [0, 12]) {
      s.down(1, s.x(0), s.y(8000));
      s.by(1, 0, roll);
      s.g.up(1, performance.now(), true);
      expect(s.sel()).toEqual([4, 5, 8300, 8500]);
    }
  });
  it('on the border of two cells the corner does not flicker', () => {
    const s = setup();
    drag(s, [1, 8000], [2, 8200], false);
    const [x, y] = [3 * s.v.laneW, s.y(8250)];
    const seen = new Set<string>();
    for (let i = 0; i < 20; i++) {
      s.move(1, x + (i % 2 ? 0.6 : -0.6), y + (i % 2 ? 0.6 : -0.6));
      seen.add(String(s.sel()));
    }
    expect([...seen]).toEqual(['1,2,8000,8200']);
    s.move(1, x + EDIT.select.hystPx + 1, y - EDIT.select.hystPx - 1);
    expect(s.sel()).toEqual([1, 3, 8000, 8300]);
  });
  it('a thumb that rests and creeps changes nothing', () => {
    const s = setup([[0, 8000], [1, 8100]]);
    drag(s, [0, 8000], [1, 8100]);
    s.s.copy();
    s.down(1, s.x(5), s.y(8300));
    s.wait(2000);
    for (let i = 0; i < 40; i++) {
      s.by(1, 0, -1);
      s.wait(100);
    }
    s.up(1);
    expect([s.s.dragging, s.ghost(), s.v.view]).toEqual([false, [0, 20.5], 8000]);
  });
  it('a touch that stops a fling is no tap', () => {
    const s = setup();
    s.v.release(3000);
    s.frame();
    s.down(1, 100, 200);
    s.wait(40);
    s.up(1);
    expect(s.sel()).toBeNull();
  });
  it('a zoom afterwards leaves the rectangle as it is', () => {
    const s = setup();
    drag(s, [1, 8000], [2, 8100]);
    s.v.ppb = 44;
    expect(s.sel()).toEqual([1, 2, 8000, 8100]);
    expect(s.s.beats).toBe(0.5);
  });
});

describe('the handles', () => {
  const grip = (s: S, i: number, dx: number, dy: number): void => {
    const h = s.s.handles[i]!;
    s.down(1, h.x + 6, h.y + 9);
    s.wait(400);
    for (let k = 0; k < 8; k++) s.by(1, dx / 8, dy / 8);
    s.up(1);
  };
  it('move one corner, across the other one too', () => {
    const s = setup();
    drag(s, [2, 8200], [4, 8600]);
    const { laneW } = s.v;
    grip(s, 1, laneW, -44);
    expect(s.sel()).toEqual([2, 5, 8200, 8700]);
    grip(s, 0, -2 * laneW, 88);
    expect(s.sel()).toEqual([0, 5, 8000, 8700]);
    grip(s, 1, -5 * laneW, 8 * 44);
    expect(s.sel()).toEqual([0, 0, 7900, 8000]);
  });
  it('are as large as a thumb needs, on both sides of the screen too', () => {
    for (const keys of [4, 7, 10])
      for (const [a, b] of [[0, keys - 1], [1, 2], [0, 0], [keys - 1, keys - 1]] as const) {
        const s = setup([], keys);
        drag(s, [a, 8100], [b, a === b ? 8500 : 8300]);
        for (const [i, h] of s.s.handles.entries()) {
          const felt = (dx: number, dy: number): boolean => {
            const [px, py] = [h.x + dx, h.y + dy];
            if (px < 0 || px > s.v.W) return false;
            return s.s.gripAt(px, py + EDIT.touchFixPx) !== null;
          };
          const range = (f: (d: number) => boolean): number => Array.from({ length: 121 }, (_, k) => k - 60).filter(f).length - 1;
          expect(range(dx => felt(dx, 0)), `${keys}K ${a}-${b} handle ${i}`).toBeGreaterThanOrEqual(44);
          expect(range(dy => felt(0, dy))).toBeGreaterThanOrEqual(44);
        }
      }
  });
  it('are round: a drag that begins beside a corner is a new one', () => {
    const s = setup();
    drag(s, [2, 8200], [4, 8500]);
    for (const [lane, time] of [[5, 8600], [5, 8500], [4, 8600], [1, 8100], [1, 8200], [2, 8100]] as const) {
      expect(s.s.gripAt(s.x(lane), s.y(time)), `${lane} ${time}`).toBeNull();
    }
    const h = s.s.handles[1]!;
    for (const [dx, dy, is] of [[20, 10, true], [-10, -20, true], [20, 20, false], [-20, -20, false]] as const) {
      expect(s.s.gripAt(h.x + dx, h.y + dy + EDIT.touchFixPx) !== null, `${dx} ${dy}`).toBe(is);
    }
  });
  it('one cell: its middle begins a new rectangle, its corners are the nearer handle, and a tap is a tap', () => {
    for (const keys of [4, 7, 10]) {
      const s = setup([], keys);
      tap(s, 3, 8200);
      const mid = (dx: number, dy: number): boolean => s.s.gripAt(s.x(3) + dx, s.y(8200) + dy) !== null;
      expect([mid(0, 0), mid(-s.v.laneW / 2, 20), mid(s.v.laneW / 2, -20)]).toEqual([false, true, true]);
      const { handles } = s.s;
      s.down(1, handles[1]!.x - 2, handles[1]!.y + 9);
      s.wait(40);
      s.up(1);
      expect(s.sel()).toEqual([3, 3, 8200, 8200]);
      expect(s.s.beats).toBe(0.25);
    }
  });
});

describe('a handle under a finger', () => {
  const landed = (): S => {
    const s = setup();
    drag(s, [2, 8200], [4, 8600]);
    s.down(1, s.s.handles[1]!.x, s.s.handles[1]!.y + EDIT.touchFixPx);
    return s;
  };
  it('moves at once, without a hold', () => {
    const s = landed();
    for (let i = 0; i < 4; i++) s.by(1, 0, -11);
    expect([s.s.dragging, s.sel(), s.v.view]).toEqual([true, [2, 4, 8200, 8700], 8000]);
  });
  it('may be held for as long as one likes; let go again, nothing has changed', () => {
    for (const ms of [300, EDIT.dropMs + 500]) {
      const s = landed();
      s.wait(ms);
      expect(s.sel()).toEqual([2, 4, 8200, 8600]);
      for (let i = 0; i < 4; i++) s.by(1, 0, -11);
      expect(s.sel()).toEqual([2, 4, 8200, 8700]);
      s.up(1);
      const t = landed();
      t.wait(ms);
      t.up(1);
      expect(t.sel()).toEqual([2, 4, 8200, 8600]);
    }
  });
  it('one of two fingers that land together zooms or scrolls', () => {
    const s = landed();
    s.wait(60);
    s.down(2, 60, 380);
    for (let i = 0; i < 10; i++) {
      s.by(1, 0, -5);
      s.by(2, 0, 5);
    }
    expect([s.g.pinch !== null, s.sel()]).toEqual([true, [2, 4, 8200, 8600]]);
  });
});

/** The same touches with SELECT off and on: the chart has to move the same. */
describe('a finger that moves at once scrolls, as without SELECT', () => {
  const same = (touch: (s: S) => void): S => {
    const [off, on] = [false, true].map(select => {
      const s = setup();
      s.s.turn(select);
      if (select) s.s.tap(3, s.v.snap(8200));
      const views: number[] = [];
      const { frame } = s;
      s.frame = ms => {
        const busy = frame(ms);
        views.push(s.v.view);
        return busy;
      };
      touch(s);
      for (let i = 0; i < 200; i++) s.frame();
      return { s, views };
    });
    expect(on!.views).toEqual(off!.views);
    expect(new Set(on!.views).size).toBeGreaterThan(5);
    expect(on!.s.sel()).toEqual([3, 3, 8200, 8200]);
    expect(on!.s.notes()).toEqual([]);
    return on!.s;
  };
  const go = (s: S, id: number, dy: number, steps = 8): void => {
    for (let i = 0; i < steps; i++) {
      s.by(id, 0, dy);
      s.frame();
    }
  };
  it('a slow drag, a fling either way, a fling that is caught', () => {
    same(s => (s.down(1, 300, 200), go(s, 1, 6, 20), s.wait(200), s.up(1)));
    same(s => (s.down(1, 300, 100), go(s, 1, 25), s.up(1)));
    same(s => (s.down(1, 300, 400), go(s, 1, -25), s.up(1)));
    same(s => {
      s.down(1, 300, 100);
      go(s, 1, 25);
      s.up(1);
      for (let i = 0; i < 6; i++) s.frame();
      s.down(1, 300, 200);
      s.frame();
      s.wait(40);
      s.up(1);
    });
  });
  it('thumbs that take turns, one that rests beside one that scrolls, and two that zoom or move together', () => {
    same(s => {
      s.down(1, 60, 100);
      go(s, 1, 20);
      s.down(2, 320, 100);
      go(s, 2, 20);
      s.up(1);
      go(s, 2, 20, 4);
      s.up(2);
    });
    for (const rest of [100, 400, 2000])
      same(s => {
        s.down(1, 30, 420);
        s.wait(rest);
        s.down(2, 320, 100);
        go(s, 2, 14, 12);
        s.up(2);
        s.wait(300);
        s.up(1);
      });
    for (const [a, b] of [[-6, 6], [9, 9]] as const)
      same(s => {
        s.down(1, 120, 200);
        s.wait(40);
        s.down(2, 260, 260);
        for (let i = 0; i < 15; i++) {
          s.by(1, 0, a);
          s.by(2, 0, b);
          s.frame();
        }
        s.up(1);
        s.up(2);
      });
  });
  it('the ghost stays where it is, however far the chart goes', () => {
    const s = setup([[0, 8000], [1, 8100]]);
    drag(s, [0, 8000], [1, 8100]);
    s.s.copy();
    for (let k = 0; k < 5; k++) {
      s.down(1, 300, 60);
      go(s, 1, 30, 10);
      s.up(1);
      for (let i = 0; i < 100; i++) s.frame();
    }
    expect(s.v.view).toBeGreaterThan(15_000);
    expect([s.ghost(), s.sel()]).toEqual([[0, 20.5], [0, 1, 8000, 8100]]);
    s.s.paste(); // it works from there too, and the chart stays
    const { view } = s.v;
    while (s.frame());
    expect([s.notes().length, s.ghost(), s.v.view]).toEqual([4, [0, 21], view]);
    expect(s.s.span).toMatchObject({ from: 8350, to: 8550 });
  });
});

describe('two fingers', () => {
  it('a second one scrolls while the first one draws, and never zooms', () => {
    const s = setup();
    drag(s, [1, 8000], [3, 8200], false);
    const { ppb } = s.v;
    s.down(2, 300, 200);
    for (let i = 0; i < 10; i++) {
      s.by(2, 0, 22);
      s.frame();
    }
    expect(s.v.view).toBeCloseTo(8000 + (220 - EDIT.slopPx) / s.v.pxPerMs);
    expect(s.sel()).toEqual([1, 3, 8000, 8700]);
    expect(s.v.ppb).toBe(ppb);
    s.wait(200);
    s.up(2);
    while (s.frame());
    s.frame();
    expect(s.sel()).toEqual([1, 3, 8000, 8700]);
    s.up(1);
    expect(s.sel()).toEqual([1, 3, 8000, 8700]);
  });
  it('without a rectangle begun they zoom, and what was selected stays', () => {
    for (const gap of [0, 60, 190]) {
      const s = setup();
      tap(s, 3, 8200);
      s.wait(400);
      s.down(1, 120, 300);
      s.wait(gap);
      s.down(2, 260, 200);
      for (let i = 0; i < 15; i++) {
        s.by(1, -2, 4);
        s.by(2, 2, -4);
        s.frame();
      }
      expect(s.g.pinch, `${gap} ms apart`).not.toBeNull();
      s.up(1);
      s.up(2);
      expect(s.v.ppb).toBeGreaterThan(200);
      expect(s.sel()).toEqual([3, 3, 8200, 8200]);
    }
  });
  it('a cell that is lit selects, however soon the other one has come', () => {
    for (const gap of [EDIT.holdWaitMs + 1, 240, 300]) {
      const s = setup();
      s.down(1, s.x(1), s.y(8000));
      s.wait(gap);
      s.down(2, 330, 200);
      for (let i = 0; i < 10; i++) {
        s.by(1, 0.2 * s.v.laneW, -8.8);
        s.frame();
      }
      expect([s.s.dragging, s.g.pinch, s.sel()], `${gap}`).toEqual([true, null, [1, 3, 8000, 8200]]);
    }
  });
  it('one of two that landed together may hold a cell once the other one is gone: its wait begins again', () => {
    for (const beside of [100, 300, 500]) {
      const s = setup();
      s.down(1, s.x(3), s.y(8200));
      s.wait(60);
      s.down(2, 30, 100);
      s.wait(beside);
      s.g.up(2, performance.now(), true);
      const [f] = [...s.g.fingers.values()];
      // a ring that is full is a cell, never one without the other
      for (let i = 0; i < 25 && !f!.armed; i++) {
        expect(s.g.canArm(f!) && performance.now() - f!.waitFrom >= EDIT.holdWaitMs).toBe(false);
        s.wait(10);
      }
      expect([f!.armed, s.sel()], `${beside}`).toEqual([true, [3, 3, 8200, 8200]]);
    }
  });
  it('side by side they move the chart', () => {
    const s = setup();
    s.down(1, 120, 200);
    s.wait(30);
    s.down(2, 260, 200);
    for (let i = 0; i < 10; i++) {
      s.by(1, 0, 15);
      s.by(2, 0, 15);
      s.frame();
    }
    expect(s.v.view).toBeGreaterThan(8200);
    s.up(1);
    s.up(2);
    expect(s.sel()).toBeNull();
  });
  it('a thumb that only grips the phone does not stop the other one from selecting, however long it has been there', () => {
    for (const ms of [300, 600, EDIT.dropMs + 100]) {
      const s = setup();
      s.down(2, 20, 300);
      s.wait(ms);
      drag(s, [1, 8000], [3, 8200]);
      s.up(2);
      expect([s.sel(), s.v.view], `${ms}`).toEqual([[1, 3, 8000, 8200], 8000]);
    }
  });
  it('a second one that was there before the first one drew scrolls too, and neither taps nor draws', () => {
    const s = setup();
    s.down(2, 330, 200);
    s.wait(260);
    drag(s, [1, 8000], [3, 8200], false);
    for (let i = 0; i < 10; i++) {
      s.by(2, 0, 10);
      s.frame();
    }
    expect([s.s.dragging, s.v.view > 8100]).toEqual([true, true]);
    s.up(2);
    while (s.frame());
    const now = s.sel();
    s.down(2, 330, 100);
    s.wait(EDIT.holdWaitMs + 20);
    s.up(2);
    expect([s.sel(), s.s.dragging]).toEqual([now, true]);
  });
  it('a tap beside a resting thumb counts, and the resting one does not take it back', () => {
    const s = setup();
    s.down(2, 20, 300);
    s.wait(300);
    tap(s, 4, 8300);
    expect(s.sel()).toEqual([4, 4, 8300, 8300]);
    s.wait(EDIT.dropMs);
    s.up(2);
    expect(s.sel()).toEqual([4, 4, 8300, 8300]);
  });
  it('a second one that lands soon after the drag has begun only scrolls', () => {
    const s = setup();
    s.down(1, s.x(1), s.y(8000));
    s.wait(EDIT.holdWaitMs + 10);
    s.move(1, s.x(2), s.y(8200));
    s.wait(60);
    s.down(2, 330, 200);
    for (let i = 0; i < 10; i++) {
      s.by(1, 0, -4);
      s.frame();
    }
    expect([s.v.ppb, s.g.pinch, s.sel()]).toEqual([176, null, [1, 2, 8000, 8300]]);
    for (let i = 0; i < 10; i++) {
      s.by(2, 0, 10);
      s.frame();
    }
    expect([s.v.ppb, s.s.dragging, s.v.view > 8100]).toEqual([176, true, true]);
  });
});

describe('a button under the other thumb', () => {
  const beat: N[] = [[0, 8000], [1, 8100]];
  it('leaves a scroll alone: the chart does not move by itself, and goes on under the finger', () => {
    const s = setup(beat);
    drag(s, [0, 8000], [1, 8100]);
    s.down(1, 300, 200);
    for (let i = 0; i < 6; i++) s.by(1, 0, 10);
    const { view } = s.v;
    expect(view).not.toBe(s.v.line); // between two rows
    for (const press of [() => s.s.copy(), () => s.s.paste(), () => s.s.paste()]) {
      s.g.finish();
      press();
      for (let i = 0; i < 20; i++) s.frame();
      expect(s.v.view).toBe(view);
    }
    s.by(1, 0, 22);
    expect(s.v.view).toBeCloseTo(view + 22 / s.v.pxPerMs);
    s.up(1);
    expect([s.notes().length, s.ghost()]).toEqual([6, [0, 21.5]]);
  });
  it('a finger that has just landed may still scroll, and is no tap any more', () => {
    for (const dy of [0, 14]) {
      const s = setup(beat);
      drag(s, [0, 8000], [1, 8100]);
      s.s.copy();
      s.down(1, 300, 200);
      s.by(1, 0, dy);
      s.g.finish();
      s.wait(40);
      s.up(1);
      expect(s.ghost()).toEqual([0, 20.5]);
    }
    const s = setup(beat);
    s.down(1, 300, 200);
    s.g.finish();
    for (let i = 0; i < 6; i++) s.by(1, 0, 10);
    expect(s.v.view).toBeCloseTo(8000 + (60 - EDIT.slopPx) / s.v.pxPerMs);
  });
  it('what is lit or drawn so far is selected, and its finger is done', () => {
    for (const drawn of [false, true]) {
      const s = setup(beat);
      s.down(1, s.x(1), s.y(8000));
      s.wait(300);
      if (drawn) s.move(1, s.x(3), s.y(8200));
      const sel = s.sel();
      s.g.finish();
      expect([s.sel(), s.s.dragging]).toEqual([sel, false]);
      if (drawn) s.move(1, s.x(5), s.y(8500));
      s.wait(EDIT.dropMs);
      s.up(1);
      expect([s.sel(), s.v.view]).toEqual([sel, 8000]);
    }
  });
});

describe('whatever the fingers do', () => {
  it('nothing is written, and with all of them lifted nothing is left half done', () => {
    let seed = 7;
    const r = (n: number): number => (seed = (seed * 48271) % 2147483647) % n;
    const s = setup(Array.from({ length: 60 }, (_, i) => [i % 7, 6000 + i * 100] as N));
    const before = s.notes().join();
    const seen = { drawn: 0, held: 0, pinched: 0 };
    for (let k = 0; k < 3000; k++) {
      if (r(40) === 0) s.s.copy();
      const ids = [1, 2, 3].slice(0, 1 + r(3));
      for (let i = 0; i < 12 + r(20); i++) {
        const id = ids[r(ids.length)]!;
        if (!s.g.fingers.has(id)) s.down(id, r(384), r(474));
        else if (r(6) === 0) s.g.up(id, performance.now(), r(5) === 0);
        else s.by(id, r(41) - 20, r(61) - 30);
        if (r(60) === 0) s.g.finish();
        s.frame([5, 16, 120, 260, 900][r(5)]);
        seen.drawn += +s.s.dragging;
        seen.held += +[...s.g.fingers.values()].some(f => f.armed);
        seen.pinched += +!!s.g.pinch;
        expect([...s.g.fingers.values()].filter(f => f.armed || f.mode === 'select').length).toBeLessThanOrEqual(1);
        expect(s.s.dragging).toBe([...s.g.fingers.values()].some(f => f.mode === 'select'));
        expect([...s.g.fingers.values()].filter(f => !f.armed && s.g.canArm(f) && performance.now() - f.waitFrom >= EDIT.holdWaitMs)).toEqual([]);
      }
      const ghost = s.ghost();
      for (const id of ids) s.g.up(id, performance.now(), true);
      if (!s.s.dragging && ghost) expect(s.ghost()).toEqual(ghost);
      const sel = s.sel();
      s.s.cancel(); // nothing that could come back
      expect([s.s.dragging, s.v.held, s.g.scroller, s.g.pinch, s.sel()]).toEqual([false, false, null, null, sel]);
      if (s.v.view > 50_000 || s.v.view < 1000) s.v.jump(8000);
    }
    expect([s.notes().join(), s.edits()]).toEqual([before, 0]);
    for (const n of Object.values(seen)) expect(n).toBeGreaterThan(100);
  });
});

describe('at the edge', () => {
  /** how far the chart goes in a second with a finger this far from the top */
  const run = (fps: number, y: number): number => {
    const s = setup();
    drag(s, [1, 8000], [3, 8200], false);
    s.move(1, s.x(3), y);
    for (let i = 0; i <= fps; i++) s.frame(1000 / fps);
    return (s.v.view - 8000) * s.v.pxPerMs;
  };
  it('the chart scrolls, as fast at any frame rate, faster the nearer', () => {
    for (const y of [-30, 0, 15, 25]) {
      const [a, b, c] = [run(30, y), run(60, y), run(120, y)];
      expect(a).toBeCloseTo(b, 0);
      expect(b).toBeCloseTo(c, 0);
    }
    const speeds = [29, 15, 0, -30].map(y => run(60, y));
    expect(speeds).toEqual([...speeds].sort((a, b) => a - b));
    expect(speeds[0]).toBeGreaterThan(100);
    expect(speeds[3]).toBeGreaterThan(1500);
    expect(run(60, 31)).toBe(0);
  });
  it('the corner goes along; leaving the edge and lifting stop it at once', () => {
    const s = setup();
    drag(s, [1, 8000], [3, 8200], false);
    s.move(1, s.x(3), 10);
    for (let i = 0; i < 60; i++) s.frame();
    const high = s.sel()![3]!;
    expect(high).toBeGreaterThan(9000);
    s.move(1, s.x(3), 100);
    const { view } = s.v;
    expect(s.frame()).toBe(false);
    expect(s.v.view).toBe(view);
    s.move(1, s.x(3), 10);
    for (let i = 0; i < 10; i++) s.frame();
    s.up(1);
    const row = s.v.view;
    while (s.frame());
    expect(Math.abs(s.v.view - row)).toBeLessThanOrEqual(50);
    expect(s.sel()![2]).toBe(8000);
  });
  it('the ends of the song end it', () => {
    const s = setup();
    s.v.jump(59_000);
    drag(s, [1, 59_000], [3, 59_200], false);
    s.move(1, s.x(3), 0);
    let n = 0;
    while (s.frame()) n++;
    expect([s.v.view, s.sel()![3]]).toEqual([60_000, 60_000]);
    expect(n).toBeGreaterThan(5);
    s.v.jump(500);
    s.move(1, s.x(3), 474);
    while (s.frame());
    expect([s.v.view, s.sel()![2]]).toEqual([0, 0]);
  });
  it('a finger that lands there scrolls nothing until it pushes on', () => {
    const s = setup();
    s.down(1, 100, 450);
    s.wait(EDIT.holdWaitMs + 10);
    s.move(1, 160, 448);
    s.frame();
    s.frame();
    expect(s.v.view).toBe(8000);
    s.move(1, 160, 474);
    s.frame();
    s.frame();
    expect(s.v.view).toBeLessThan(8000);
  });
});

describe('the buttons', () => {
  const beat: N[] = [[0, 8000], [1, 8100], [2, 8200], [3, 8300]];
  it('COPY, then PASTE again and again makes a row; UNDO takes the ghost back with it', () => {
    const s = setup(beat);
    drag(s, [0, 8000], [3, 8300]);
    s.s.copy();
    expect([s.sel(), s.ghost()]).toEqual([[0, 3, 8000, 8300], [0, 21]]);
    for (let i = 0; i < 3; i++) s.s.paste();
    expect([s.notes().length, s.ghost(), s.sel()]).toEqual([16, [0, 24], null]);
    const back = s.doc.undo()!;
    s.s.travelled(back, false);
    expect([s.notes().length, s.ghost()]).toEqual([12, [0, 23]]);
    s.s.travelled(s.doc.redo()!, true);
    expect([s.notes().length, s.ghost()]).toEqual([16, [0, 24]]);
  });
  it('a tap takes the ghost along, kept within the lanes; a drag ends it, and PASTE first brings it to what was selected', () => {
    const s = setup(beat);
    drag(s, [0, 8000], [3, 8300]);
    s.s.copy();
    tap(s, 1, 8600);
    expect(s.ghost()).toEqual([1, 21.5]);
    // what was copied is not marked any more, so DEL cannot take it from somewhere out of sight
    expect([s.sel(), s.s.can]).toEqual([null, { copy: false, paste: true, flip: true, del: false }]);
    s.down(1, s.x(6), s.y(8700)); // slow, and rolling
    s.wait(150);
    s.by(1, 4, 14);
    s.wait(150);
    s.up(1);
    while (s.frame());
    expect([s.ghost(), s.sel()]).toEqual([[3, 21.75], null]);
    drag(s, [2, 8500], [4, 8700]);
    expect([s.ghost(), s.sel()]).toEqual([null, [2, 4, 8500, 8700]]);
    expect(s.s.can).toEqual({ copy: false, paste: true, flip: false, del: false });
    expect(s.s.box).toBeNull();
    expect([s.s.paste(), s.notes().length, s.sel(), s.ghost()]).toEqual([null, 4, null, [2, 21.25]]);
    expect(s.s.box).toMatchObject({ left: 2, right: 5, from: 8450, to: 8850 }); // as large as what was copied, not as what was selected
    s.s.paste();
    expect(s.notes()).toEqual(['0:8000', '1:8100', '2:8200', '3:8300', '2:8500', '3:8600', '4:8700', '5:8800']);
    expect(s.ghost()).toEqual([2, 22.25]);
  });
  it('FLIP turns the ghost, or the notes where they are; again turns them back', () => {
    const s = setup(beat);
    drag(s, [0, 8000], [3, 8300]);
    s.s.copy();
    s.s.flip();
    expect(s.notes()[0]).toBe('0:8000');
    s.s.paste();
    expect(s.notes().slice(4)).toEqual(['3:8400', '2:8500', '1:8600', '0:8700']);
    drag(s, [0, 8000], [3, 8300]);
    s.s.flip();
    expect(s.notes().slice(0, 4)).toEqual(['3:8000', '2:8100', '1:8200', '0:8300']);
    s.s.flip();
    expect(s.notes().slice(0, 4)).toEqual(['0:8000', '1:8100', '2:8200', '3:8300']);
  });
  it('FLIP brings back what it left out when it is pressed again, also if nothing is left to flip', () => {
    for (const more of [[], [[1, 8100], [2, 8100]]] as N[][]) {
      const s = setup([[0, 8000, 8800], [3, 8600], ...more]);
      const was = s.notes();
      drag(s, [0, 8000], [3, 8300]);
      s.s.flip();
      expect([s.notes(), s.s.left?.notes]).toEqual([was.slice(1), [{ col: 3, time: 8000, end: 8800 }]]);
      expect(s.s.can.flip).toBe(true);
      s.s.flip();
      expect([s.notes(), s.s.left]).toEqual([was, null]);
      s.s.flip();
      expect(s.notes()).toEqual(was.slice(1));
      s.s.travelled(s.doc.undo()!, false);
      expect([s.notes(), s.s.left, s.sel()]).toEqual([was, null, [0, 3, 8000, 8300]]);
    }
  });
  it('the same button elsewhere flips what is there', () => {
    const s = setup([[0, 7000, 7800], [3, 7600], [1, 8000]]);
    s.v.jump(7000);
    drag(s, [0, 7000], [3, 7300]);
    s.s.flip();
    s.v.jump(8000);
    drag(s, [0, 8000], [3, 8300]);
    s.s.flip();
    expect(s.notes()).toEqual(['3:7600', '2:8000']);
  });
  it('UNDO of a FLIP of pasted notes leaves the ghost where it is', () => {
    const s = setup(beat);
    drag(s, [0, 8000], [3, 8300]);
    s.s.copy();
    s.s.paste();
    drag(s, [0, 8400], [3, 8700]);
    s.s.flip();
    tap(s, 0, 8800);
    s.s.travelled(s.doc.undo()!, false);
    expect(s.ghost()).toEqual([0, 22]);
    s.s.travelled(s.doc.undo()!, false);
    expect(s.ghost()).toEqual([0, 21]);
  });
  it('PASTE leaves out what collides and changes nothing that is there; with nothing to write it cannot be pressed', () => {
    const s = setup([...beat, [2, 8400], [2, 8500, 8560]]);
    drag(s, [0, 8000], [3, 8300]);
    s.s.copy();
    s.s.paste();
    expect(s.notes()).toEqual(['0:8000', '1:8100', '2:8200', '3:8300', '0:8400', '2:8400', '1:8500', '2:8500-8560', '2:8600', '3:8700']);
    tap(s, 1, 8400);
    expect(s.s.plan).toEqual({ add: [1, 3, 4].map((col, i) => ({ col, time: [8400, 8600, 8700][i], end: null })), out: [{ col: 2, time: 8500, end: null }] });
    tap(s, 0, 8000); // all of it is there already
    expect([s.s.plan, s.s.can.paste]).toEqual([{ add: [], out: [] }, false]);
    s.v.fixed = [0, 1, 2, 3].map(col => ({ col, time: 7800, end: 8200 }));
    tap(s, 0, 7800);
    expect([s.s.plan!.out.length, s.s.can.paste]).toEqual([4, false]);
  });
  it('UNDO under a thumb that holds a cell takes the ghost back with it all the same', () => {
    const s = setup(beat);
    drag(s, [0, 8000], [3, 8300]);
    s.s.copy();
    s.s.paste();
    s.down(1, s.x(5), s.y(8100));
    s.wait(300);
    expect(s.ghost()).toBeNull();
    s.s.travelled(s.doc.undo()!, false);
    s.wait(EDIT.dropMs);
    expect(s.ghost()).toEqual([0, 21]);
  });
  it('DEL is one step and keeps the cells; COPY then DEL then PASTE puts it back', () => {
    const s = setup(beat);
    drag(s, [0, 8000], [3, 8300]);
    s.s.copy();
    s.s.del();
    expect([s.notes(), s.s.can]).toEqual([[], { copy: false, paste: true, flip: true, del: false }]);
    tap(s, 0, 8000);
    s.s.paste();
    expect(s.notes()).toEqual(['0:8000', '1:8100', '2:8200', '3:8300']);
    expect(s.doc.notes.sorted.map(n => n.line)).toEqual([0, 1, 2, 3]);
    s.doc.undo();
    s.doc.undo();
    expect([s.notes().length, s.doc.canUndo]).toEqual([4, false]);
  });
  it('nothing to do: nothing can be pressed', () => {
    const s = setup(beat);
    expect(s.s.can).toEqual({ copy: false, paste: false, flip: false, del: false });
    tap(s, 0, 8000);
    expect(s.s.can).toEqual({ copy: true, paste: false, flip: false, del: true });
    drag(s, [0, 8000], [1, 8000]);
    expect(s.s.can).toEqual({ copy: true, paste: false, flip: true, del: true });
  });
  it('off again, nothing is left but the clip', () => {
    const s = setup(beat);
    drag(s, [0, 8000], [3, 8300]);
    s.s.copy();
    s.s.turn(false);
    s.s.turn(true);
    expect([s.sel(), s.ghost(), s.s.clip?.notes.length]).toEqual([null, null, 4]);
  });
});
