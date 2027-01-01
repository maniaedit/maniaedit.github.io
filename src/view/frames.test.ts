import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Frames } from './frames';

/** A page and a worker on one clock. Both get frames at their own pace; messages take a moment. */
const PAGE = 1000 / 60;
const TICK = 1000 / 120;
/** `slow`: every picture of the page takes so many of its frames. `full`: each picture at a tick costs three more refreshes. */
const world = { hidden: false, silent: false, slow: 1, full: false, workerFrames: 0, seen: [] as (() => void)[] };

/** The next frame of so many ms, or one after it. Made-up timers are up to a ms early: that is still the last frame. */
const every = (gap: number) => (f: (t: number) => void, skip = 0): number => {
  const n = Math.floor((performance.now() + 1) / gap) + 1 + skip;
  return setTimeout(() => f(n * gap), n * gap - performance.now()) as unknown as number;
};
/** Messages arrive a moment later, in the order they were sent. */
const inTurn = (hear: (data: unknown) => void) => {
  const sent: unknown[] = [];
  return (data: unknown): void => {
    sent.push(data);
    setTimeout(() => hear(sent.shift()), 1);
  };
};

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'performance'] });
  Object.assign(world, { hidden: false, silent: false, slow: 1, full: false, workerFrames: 0, seen: [] });
  let source = '';
  const page = every(PAGE);
  vi.stubGlobal('HTMLCanvasElement', class { transferControlToOffscreen(): void {} });
  vi.stubGlobal('document', { get hidden() { return world.hidden; }, addEventListener: (_: string, f: () => void) => world.seen.push(f) });
  vi.stubGlobal('Blob', class { constructor(parts: string[]) { source = parts.join(''); } });
  vi.stubGlobal('URL', { createObjectURL: () => 'x' });
  const wanted = new Set<number>();
  let id = 0;
  vi.stubGlobal('requestAnimationFrame', (f: (t: number) => void) => {
    const own = ++id;
    wanted.add(own);
    page(function show(t): void {
      if (world.hidden) page(show);
      else if (wanted.delete(own)) f(t);
    }, world.slow - 1);
    return own;
  });
  vi.stubGlobal('cancelAnimationFrame', (own: number) => wanted.delete(own));
  vi.stubGlobal('Worker', class {
    onmessage: (e: { data: unknown }) => void = () => {};
    readonly postMessage: (data: unknown) => void;
    constructor() {
      const tick = every(TICK);
      let sent = false;
      const frame = (f: (t: number) => void): number => tick(function go(t): void {
        if (world.silent) return void tick(go);
        world.workerFrames++;
        f(t);
      }, world.full && sent ? 3 : 0);
      const post = inTurn(data => this.onmessage({ data }));
      const hear = new Function('postMessage', 'requestAnimationFrame', `let onmessage;${source};return onmessage`)(post, frame) as (e: { data: unknown }) => void;
      this.postMessage = inTurn(data => {
        sent = data === 2;
        hear({ data });
      });
    }
  });
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe('frames', () => {
  it('takes the ticks once they are known to be more, and nothing runs when nothing moves', () => {
    const at: [number, boolean][] = [];
    let until = 1000;
    const frames: Frames = new Frames(t => {
      at.push([t, frames.free]);
      if (t < until) frames.next(true);
    });
    frames.next(true);
    vi.advanceTimersByTime(2000);
    expect(at.slice(0, 5).every(f => !f[1])).toBe(true);
    const first = at.findIndex(f => f[1]);
    expect(at[first]![0]).toBeLessThan(250);
    const gaps = at.slice(first + 1, -1).map((f, i) => f[0] - at[first + i]![0]);
    expect(Math.max(...gaps)).toBeLessThan(TICK + 0.01);
    expect([frames.pageGap, frames.tickGap].map(g => Math.round(g * 10) / 10)).toEqual([16.7, 8.3]);
    expect(at.slice(-2).map(f => f[1])).toEqual([true, false]); // the last one is on the page's canvas
    const { workerFrames } = world;
    const { length } = at;
    vi.advanceTimersByTime(1000);
    expect([world.workerFrames, at.length, vi.getTimerCount()]).toEqual([workerFrames, length, 0]);
    // what a finger moves has the page's frames; what moves by itself after it the ticks at once
    until = Infinity;
    at.length = 0;
    frames.next(false);
    vi.advanceTimersByTime(200);
    expect(at[0]![1]).toBe(false);
    expect(at[2]![1]).toBe(true);
  });

  const share = (ms: number): number => {
    let all = 0;
    let free = 0;
    const frames: Frames = new Frames(() => {
      all++;
      if (frames.free) free++;
      frames.next(true);
    });
    frames.next(true);
    vi.advanceTimersByTime(ms);
    return free / all;
  };
  it('a phone that is late itself gets no more to draw', () => {
    world.slow = 2;
    expect(share(3000)).toBe(0);
  });
  it('a phone that cannot draw so many goes back to the page, and tries again only now and then', () => {
    world.full = true;
    const part = share(10_000);
    expect(part).toBeGreaterThan(0);
    expect(part).toBeLessThan(0.2);
  });

  it('whatever happens: who asks gets one picture, and soon', () => {
    for (let seed = 1; seed <= 60; seed++) {
      let n = seed;
      const random = (): number => (n = (n * 16807) % 2147483647) / 2147483647;
      let asked = -1;
      let drawn = 0;
      const ask = (own: boolean): void => {
        if (asked < 0) asked = performance.now();
        frames.next(own);
      };
      const frames: Frames = new Frames(() => {
        expect(asked, `seed ${seed}: a picture nobody asked for`).toBeGreaterThanOrEqual(0);
        asked = -1;
        drawn++;
        if (random() < 0.97) ask(random() < 0.97);
        else if (frames.free) asked = performance.now(); // one more, on the page's canvas
      });
      for (let i = 0; i < 400; i++) {
        vi.advanceTimersByTime(random() * 40);
        const what = random();
        if (what < 0.3) ask(random() < 0.7);
        else if (what < 0.35) frames.compare();
        else if (what < 0.4) {
          frames.cancel();
          asked = -1;
          if (random() < 0.5) ask(true);
        } else if (what < 0.45) {
          world.hidden = !world.hidden;
          for (const f of world.seen) f();
          if (asked >= 0) asked = performance.now();
        } else if (what < 0.48) world.silent = !world.silent;
        if (asked >= 0 && !world.hidden) expect(performance.now() - asked, `seed ${seed}, step ${i}`).toBeLessThan(260);
      }
      expect(drawn).toBeGreaterThan(100);
      world.hidden = world.silent = false;
      frames.cancel();
      asked = -1;
      vi.advanceTimersByTime(500);
      const { workerFrames } = world;
      vi.advanceTimersByTime(500);
      expect(world.workerFrames, `seed ${seed}: the worker rests`).toBe(workerFrames);
      world.seen.length = 0;
    }
  });
});
