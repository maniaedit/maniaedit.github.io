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
    expect(v).toBeLessThan(1 + CLOCK.smoothJumpSec + 0.001);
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
    // ahead 0.2 s: song 0..200 at once, 0 included, 200 not yet
    expect(s.next(c, 1, beats)).toEqual([{ time: 0, when: 1 }, { time: 100, when: 1.1 }]);
    expect(s.next(c, 1.01, beats).map(t => t.time)).toEqual([200]);
    expect(s.next(c, 1.01, beats)).toEqual([]);
    expect(s.next(c, 1.005, beats)).toEqual([]); // jitter
    const all: number[] = [];
    for (let a = 1.02; a < 3; a += 0.037) all.push(...s.next(c, a, beats).map(t => t.time));
    expect(all).toEqual(beats(300, 3100).slice(0, all.length));
    expect(all.length).toBeGreaterThan(17);
  });

  it('skips what is too late after a stall and goes on', () => {
    const c = new SongClock();
    const s = new TickScheduler();
    c.play(0, 0);
    s.restart(c, 0);
    s.next(c, 0, beats); // done to 200
    // 1.51 s: 200..1400 are gone (1400 is 110 ms late); 1500 is 10 ms late, so it plays now; 1600, 1700 are ahead
    expect(s.next(c, 1.51, beats)).toEqual([
      { time: 1500, when: 1.51 },
      { time: 1600, when: 1.6 },
      { time: 1700, when: 1.7 },
    ]);
  });

  it('starts over after a seek, follows the rate, is silent when paused', () => {
    const c = new SongClock();
    const s = new TickScheduler();
    c.setRate(0.5, 0);
    c.seek(1000, 0);
    expect(s.next(c, 0, beats)).toEqual([]);
    c.play(0, 0);
    s.restart(c, 0);
    expect(s.next(c, 0, beats)).toEqual([{ time: 1000, when: 0 }]); // 0.2 s * 0.5 = 100 ms of song
    expect(s.next(c, 0.1, beats)).toEqual([{ time: 1100, when: 0.2 }]);
    c.seek(300, 0.1, 0);
    s.restart(c, 0.1);
    expect(s.next(c, 0.1, beats)).toEqual([{ time: 300, when: 0.1 }]);
  });
});
