import { describe, expect, it } from 'vitest';
import { CLOCK } from '../numbers';
import { AudioTimeSmoother, SongClock } from './clock';
import { TickScheduler } from './ticker';

describe('song clock', () => {
  it('counts from the moment the sound is due', () => {
    const c = new SongClock();
    c.seek(2000, 10);
    expect(c.play(10, 0.05)).toBe(10.05);
    expect(c.songTime(10.02)).toBe(2000); // the sound has not begun
    expect(c.songTime(11.05)).toBeCloseTo(3000, 6); // 1 s later
    expect(c.audioTimeOf(3000)).toBeCloseTo(11.05, 9);
  });

  it('runs at a rate', () => {
    const c = new SongClock();
    c.setRate(0.5, 0);
    c.play(0, 0);
    expect(c.songTime(4)).toBe(2000); // 4 s * 0.5
    expect(c.audioTimeOf(2000)).toBe(4);
    // from 4 s on at 1.5: 2000 + 2 s * 1500 = 5000
    c.setRate(1.5, 4);
    expect(c.songTime(4)).toBe(2000);
    expect(c.songTime(6)).toBe(5000);
    expect(() => c.setRate(0, 6)).toThrow(RangeError);
  });

  it('holds the picture back by the visual offset, in real time', () => {
    const c = new SongClock();
    c.setVisualOffset(200);
    c.play(0, 0);
    expect(c.viewTime(0.1)).toBe(0); // waits at the start
    expect(c.viewTime(1)).toBe(800); // 1000 - 200
    expect(c.songTime(1)).toBe(1000);
    const slow = new SongClock();
    slow.setVisualOffset(200);
    slow.setRate(0.5, 0);
    slow.play(0, 0);
    expect(slow.viewTime(1)).toBe(400); // (1000 - 200) * 0.5
    const early = new SongClock();
    early.setVisualOffset(-100);
    early.play(0, 0);
    expect(early.viewTime(1)).toBe(1100);
  });

  it('pauses where the picture is and resumes there', () => {
    const c = new SongClock();
    c.setVisualOffset(150);
    c.play(0, 0);
    expect(c.pause(1)).toBe(850);
    expect([c.viewTime(5), c.songTime(5)]).toEqual([850, 850]);
    c.play(9, 0);
    expect(c.viewTime(9)).toBe(850);
    expect(c.songTime(9.1)).toBeCloseTo(950, 6);
    expect(c.viewTime(9.1)).toBe(850); // still waiting for the ear
    expect(c.viewTime(10)).toBeCloseTo(1700, 6); // 850 + 1000 - 150
  });

  it('seeks back and forth, playing or paused', () => {
    const c = new SongClock();
    c.play(0, 0);
    expect(c.viewTime(3)).toBe(3000);
    expect(c.seek(500, 3, 0.05)).toBe(3.05);
    expect(c.viewTime(3)).toBe(500);
    expect(c.viewTime(4.05)).toBeCloseTo(1500, 6);
    c.pause(4.05);
    c.seek(7000, 4.1);
    expect(c.viewTime(99)).toBe(7000);
  });

  it('never goes back from jitter, but follows a moved offset', () => {
    const c = new SongClock();
    c.play(0, 0);
    expect([1, 1.01, 1.005, 0.9, 1.02].map(t => c.viewTime(t))).toEqual([1000, 1010, 1010, 1010, 1020]);
    c.setVisualOffset(50);
    expect(c.viewTime(1.02)).toBe(970);
  });

  it('does not jump when the rate changes under an offset', () => {
    const c = new SongClock();
    c.setVisualOffset(200);
    c.play(0, 0);
    expect(c.viewTime(2)).toBe(1800);
    c.setRate(1.5, 2);
    // 2000 - 200*1.5 = 1700 would step back: it waits, then runs. At 3 s: 2000 + (1000-200)*1.5 = 3200
    expect(c.viewTime(2)).toBe(1800);
    expect(c.viewTime(3)).toBe(3200);
  });

  it('takes a new rate that counts from a moment ahead', () => {
    const c = new SongClock();
    c.setVisualOffset(200);
    c.play(0, 0);
    expect(c.setRate(0.5, 1)).toBe(1); // pressed at 0.9
    expect(c.songTime(0.95)).toBe(950); // still the old one
    expect(c.songTime(1)).toBe(1000);
    expect(c.songTime(2)).toBe(1500);
    // the picture shows at 1.1 what was heard from the clock at 0.9, and the new rate from 1.2 on
    expect(c.viewTime(1.1)).toBeCloseTo(900, 6);
    expect(c.viewTime(1.2)).toBeCloseTo(1000, 6);
    expect(c.viewTime(2.2)).toBeCloseTo(1500, 6);
    expect(c.audioTimeOf(950)).toBeCloseTo(0.95, 9);
    expect(c.audioTimeOf(1500)).toBeCloseTo(2, 9);
    c.setRate(2, 2);
    expect([0.5, 1.5, 2.5].map(t => c.songTime(t))).toEqual([500, 1250, 2500]);
    expect(c.audioTimeOf(1250)).toBeCloseTo(1.5, 9);
    c.seek(0, 3); // a seek forgets the former rates
    expect(c.songTime(2.5)).toBe(0);
  });

  it('stays exact through more changes than it remembers', () => {
    const c = new SongClock();
    c.play(0, 0);
    let ms = 0;
    for (let i = 1; i <= 3 * CLOCK.ratesKept; i++) {
      ms += i === 1 ? 100 : 100 * (i % 2 ? 1.5 : 0.5);
      c.setRate(i % 2 ? 0.5 : 1.5, i / 10);
    }
    expect(c.songTime((3 * CLOCK.ratesKept) / 10)).toBeCloseTo(ms, 6);
  });

  it('play twice is play once', () => {
    const c = new SongClock();
    c.play(0, 0);
    c.play(5, 0);
    expect(c.songTime(6)).toBe(6000);
  });

  it('starts the file at the right place', () => {
    const c = new SongClock();
    c.seek(3000, 0);
    c.play(10, 0);
    expect(c.fileStart()).toEqual({ when: 10, from: 3 });
    expect(c.fileStart(26)).toEqual({ when: 10, from: 3.026 }); // song time 0 lies 26 ms into the file
    const early = new SongClock();
    early.setRate(2, 0);
    early.seek(-1000, 0);
    early.play(10, 0);
    expect(early.fileStart()).toEqual({ when: 10.5, from: 0 }); // 1000 ms of song at rate 2 = 0.5 s
  });
});

describe('smoother', () => {
  it('turns steps into an even run', () => {
    // the audio clock moves in steps of 21.3 ms, frames come every 8.33 ms
    const s = new AudioTimeSmoother();
    const step = 1024 / 48000;
    const moves: number[] = [];
    let last = 0;
    for (let i = 0; i < 1200; i++) {
      const real = (i * 25) / 3 / 1000;
      const v = s.update(Math.floor(real / step) * step, real * 1000);
      expect(v).toBeGreaterThanOrEqual(last);
      if (i > 100) {
        moves.push(v - last);
        expect(Math.abs(v - (real - step / 2))).toBeLessThan(0.008); // half a step behind on average
      }
      last = v;
    }
    // raw, a frame moves 0 or 21.3 ms; smoothed, always close to 8.33
    expect(Math.min(...moves)).toBeGreaterThan(0.006);
    expect(Math.max(...moves)).toBeLessThan(0.0105);
  });
  /** At so many frames a second, with steps of so many ms: how uneven (95 %, ms in a frame), and how far from the sound after `from` ms. */
  const run = (hz: number, step: number, from: number, shift = (_ms: number): number => 0): { uneven: number; off: number } => {
    const uneven: number[] = [];
    let off = 0;
    for (let start = 0; start < 10; start++) {
      const s = new AudioTimeSmoother();
      const into = (start / 10) * step;
      let last = -Infinity;
      for (let i = 0; i < hz * 6; i++) {
        const t = (i * 1000) / hz;
        const late = (i * 7919) % 3; // the page reads the clock 0 to 2 ms after the frame began
        const heard = t + late + shift(t);
        const v = s.update((Math.floor((heard + into) / step) * step - into) / 1000, t) * 1000;
        expect(v).toBeGreaterThanOrEqual(last);
        if (t > from) {
          uneven.push(Math.abs(v - last - 1000 / hz));
          off = Math.max(off, Math.abs(v - (t + 1 + shift(t) - step / 2)));
        }
        last = v;
      }
    }
    return { uneven: uneven.sort((a, b) => a - b)[Math.floor(uneven.length * 0.95)]!, off };
  };
  it.each([60, 120])('is even and with the sound at %i frames a second, however long the steps are', hz => {
    for (const [step, uneven, off] of [[3, 0.1, 1], [10, 0.15, 2.5], [20, 0.3, 5], [40, 0.65, 9], [100, 1.5, 24]] as const) {
      const r = run(hz, step, 300);
      expect(r.uneven, `steps of ${step} ms`).toBeLessThan(uneven);
      expect(r.off, `steps of ${step} ms`).toBeLessThan(off);
    }
  });
  it('finds the sound again after the clock stood still for a while', () => {
    const off = (hz: number, gap: number, after: number): number => run(hz, 10, 1000 + gap + after, t => -Math.min(gap, Math.max(0, t - 1000))).off;
    for (const hz of [60, 120])
      for (const gap of [30, 50, 100, 400]) {
        expect(off(hz, gap, 1000), `${gap} ms`).toBeLessThan(12);
        expect(off(hz, gap, 2500), `${gap} ms`).toBeLessThan(4);
      }
  });
  it('takes a jump forward at once, holds on a jump back, and starts anew after reset', () => {
    const s = new AudioTimeSmoother();
    s.update(1, 0);
    expect(s.update(5, 10)).toBe(5);
    expect(s.update(2, 20)).toBe(5);
    s.reset();
    expect(s.update(2, 30)).toBe(2);
  });
  it('stands still when the audio clock does', () => {
    const s = new AudioTimeSmoother();
    let v = 0;
    for (let i = 0; i < 1000; i++) v = s.update(1, i * 16);
    expect(v).toBeLessThan(1 + CLOCK.smoothSec.jump + 0.001);
  });
});

describe('the rate of the picture', () => {
  it('changes when the sound of the change is heard, and not before the picture got that far', () => {
    const c = new SongClock();
    c.setVisualOffset(300);
    c.play(1, 0);
    c.setRate(0.5, 1.1); // while the picture still stands
    c.setRate(2, 2);
    expect([1, 1.2, 1.39, 1.41, 2.29, 2.31].map(t => c.viewRate(t))).toEqual([1, 1, 1, 0.5, 0.5, 2]);
    // a frame before and after: the speed of the picture is the rate that is told
    for (const t of [1.35, 1.8, 2.5]) {
      const from = c.viewTime(t);
      expect((c.viewTime(t + 0.01) - from) / 10).toBeCloseTo(c.viewRate(t), 9);
    }
    c.pause(3);
    expect(c.viewRate(3)).toBe(2);
  });
});

describe('tick scheduler', () => {
  const beats = (from: number, to: number) => {
    const out: number[] = [];
    for (let t = Math.ceil(from / 100) * 100; t < to; t += 100) out.push(t);
    return out;
  };

  it('hands over each sound once, ahead of time', () => {
    const c = new SongClock();
    const s = new TickScheduler();
    c.play(1, 0);
    s.restart(c, 1);
    // ahead 0.5 s: song 0..500 at once, 0 included, 500 not yet
    expect(s.next(c, 1, beats)).toEqual([0, 100, 200, 300, 400].map(time => ({ time, when: 1 + time / 1000 })));
    expect(s.next(c, 1.01, beats).map(t => t.time)).toEqual([500]);
    expect(s.next(c, 1.01, beats)).toEqual([]);
    expect(s.next(c, 1.005, beats)).toEqual([]); // jitter
    const all: number[] = [];
    for (let a = 1.02; a < 3; a += 0.037) all.push(...s.next(c, a, beats).map(t => t.time));
    expect(all).toEqual(beats(600, 3500).slice(0, all.length));
    expect(all.length).toBeGreaterThan(17);
  });

  it('skips what is too late after a stall and goes on', () => {
    const c = new SongClock();
    const s = new TickScheduler();
    c.play(0, 0);
    s.restart(c, 0);
    s.next(c, 0, beats); // done to 500
    // 1.51 s: 500..1400 are gone (1400 is 110 ms late); 1500 is 10 ms late, so it plays now; 1600 to 2000 are ahead
    expect(s.next(c, 1.51, beats)).toEqual([1510, 1600, 1700, 1800, 1900, 2000].map(t => ({ time: t === 1510 ? 1500 : t, when: t / 1000 })));
  });

  it('gives the sounds after a change of the rate once more, at their new moments', () => {
    const c = new SongClock();
    c.play(0, 0);
    const ticks = new TickScheduler();
    ticks.restart(c, 0);
    const times = Array.from({ length: 100 }, (_, i) => i * 20);
    const between = (from: number, to: number): number[] => times.filter(t => t >= from && t < to);
    let given = ticks.next(c, 0, between);
    const at = c.setRate(0.5, 0.05);
    ticks.rateChanged(c, at);
    given = given.filter(t => t.when < at); // what Audio.cancelTicks(at) does
    for (let now = 0.02; now < 1; now += 0.02) given.push(...ticks.next(c, now, between));
    expect(given.map(t => t.time)).toEqual(times.slice(0, given.length));
    for (const t of given) expect(t.when).toBeCloseTo(t.time < 50 ? t.time / 1000 : 0.05 + (t.time - 50) / 500, 9);
  });

  it('starts over after a seek, follows the rate, is silent when paused', () => {
    const c = new SongClock();
    const s = new TickScheduler();
    c.setRate(0.5, 0);
    c.seek(1000, 0);
    expect(s.next(c, 0, beats)).toEqual([]);
    c.play(0, 0);
    s.restart(c, 0);
    expect(s.next(c, 0, beats)).toEqual([{ time: 1000, when: 0 }, { time: 1100, when: 0.2 }, { time: 1200, when: 0.4 }]); // 0.5 s * 0.5 = 250 ms of song
    expect(s.next(c, 0.2, beats)).toEqual([{ time: 1300, when: 0.6 }]);
    c.seek(300, 0.1, 0);
    s.restart(c, 0.1);
    expect(s.next(c, 0.1, beats).map(t => t.time)).toEqual([300, 400, 500]);
  });
});
