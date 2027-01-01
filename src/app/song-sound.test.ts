import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { RATE_SOUND } from '../data/config';
import { SongSound, warmUp } from './song-sound';

const HZ = 48000;
/** An audio clock moved by hand, and what it was given to play. */
class Clock {
  currentTime = 0;
  nodes: { from: number; to: number; offset: number; whole: boolean }[] = [];
  createBuffer = (channels: number, length: number, hz: number): unknown => {
    const data = Array.from({ length: channels }, () => new Float32Array(length));
    return { numberOfChannels: channels, length, sampleRate: hz, duration: length / hz, getChannelData: (c: number) => data[c]! };
  };
  createBufferSource = (): unknown => {
    const clock = this;
    let mine: (typeof this.nodes)[number] | undefined;
    const node = {
      buffer: null as null | AudioBuffer,
      connect() {},
      disconnect() {},
      start(when: number, offset = 0) {
        mine = { from: when, to: when + node.buffer!.duration - offset, offset, whole: node.buffer!.duration > 1 };
        clock.nodes.push(mine);
      },
      stop(when = 0) {
        if (!mine) throw new Error('not started');
        mine.to = Math.min(Math.max(when, clock.currentTime), mine.from + (node.buffer!.duration - mine.offset)); // as in a browser the last stop counts
      },
    };
    return node;
  };
  /** Time goes on, and the timers of the page with it. */
  run(seconds: number, page = true): void {
    for (let t = 0; t < seconds; t += 0.01) {
      this.currentTime += 0.01;
      if (page) vi.advanceTimersByTime(10);
    }
  }
  /** All that is heard, in order: no gap and no overlap of half a sample or more. */
  check(from: number, to: number): void {
    const heard = this.nodes.filter(n => n.to - n.from > 1e-9).sort((a, b) => a.from - b.from);
    expect(heard[0]!.from).toBeCloseTo(from, 9);
    heard.slice(1).forEach((n, i) => expect(Math.abs(n.from - heard[i]!.to)).toBeLessThan(0.5 / HZ));
    expect(heard.at(-1)!.to).toBeGreaterThanOrEqual(to);
  }
}

describe('a song on the audio clock', () => {
  let clock: Clock;
  let buffer: AudioBuffer;
  let sound: SongSound;
  beforeEach(() => {
    vi.useFakeTimers();
    clock = new Clock();
    buffer = clock.createBuffer(1, 20 * HZ, HZ) as AudioBuffer;
    buffer.getChannelData(0).forEach((_, i, x) => (x[i] = 0.3 * Math.sin(i / 20)));
    sound = new SongSound(clock as unknown as BaseAudioContext, {} as AudioNode, buffer);
  });
  afterEach(() => vi.useRealTimers());

  it('is one node at 1.00x, as it always was', () => {
    sound.start(0.05, 3.25);
    clock.run(2);
    expect(clock.nodes).toEqual([{ from: 0.05, to: 0.05 + 16.75, offset: 3.25, whole: true }]);
    expect(sound.ahead).toBe(Infinity);
  });

  it('plays without a gap or an overlap through changes of the rate, and ends in one node at the place of the clock', () => {
    sound.start(0.05, 2);
    let at = 0.05;
    let song = 2;
    let rate = 100;
    for (const [wait, next] of [[1, 50], [0.02, 55], [0.02, 60], [0.7, 200], [0.3, 100], [0.01, 75], [0.5, 100]] as const) {
      clock.run(wait);
      const from = sound.setRate(next);
      expect(from).toBeGreaterThan(clock.currentTime);
      expect(from).toBeLessThan(clock.currentTime + RATE_SOUND.longestLeadSec * 2);
      song += ((from - at) * rate) / 100;
      at = from;
      rate = next;
    }
    clock.run(2);
    clock.check(0.05, clock.currentTime);
    const whole = clock.nodes.at(-1)!;
    expect(whole.whole).toBe(true);
    expect(Math.abs(whole.offset - (song + whole.from - at))).toBeLessThan(1 / HZ);
  });

  it('counts the second of two presses in one moment from no earlier than the first', () => {
    sound.start(0.05, 2);
    clock.run(1);
    // a first change that takes long is put off
    let slow = true;
    const now = vi.spyOn(performance, 'now').mockImplementation(() => (slow ? (at += 60) : at));
    let at = 0;
    const first = sound.setRate(95);
    slow = false;
    const second = sound.setRate(90);
    now.mockRestore();
    expect(first).toBeGreaterThan(clock.currentTime + RATE_SOUND.leadSec + 0.01);
    expect(second).toBe(first);
    clock.run(1);
    clock.check(0.05, clock.currentTime);
  });

  it('warms up without playing anything', async () => {
    const warm = warmUp(buffer);
    await vi.runAllTimersAsync();
    await warm;
    expect(clock.nodes).toEqual([]);
  });

  it('has sound for a page that stands still', () => {
    sound.start(0.05, 0, 75);
    clock.run(1);
    expect(sound.ahead).toBeGreaterThan(0.9);
    for (let i = 0; i < 5; i++) {
      clock.run(0.6, false);
      clock.run(0.05);
    }
    clock.check(0.05, clock.currentTime);
  });

  it('goes on at the right place after the page stood still for longer', () => {
    sound.start(0.05, 0, 75);
    clock.run(1);
    clock.run(3, false);
    expect(sound.ahead).toBeLessThan(0);
    clock.run(0.1);
    expect(clock.nodes.at(-1)!.from).toBeGreaterThan(4);
    expect(sound.ahead).toBeGreaterThan(0.5);
  });

  it('is silent at once after stop, and when the song is over', () => {
    sound.start(0.05, 19, 50);
    clock.run(4);
    const made = clock.nodes.length;
    clock.run(2);
    expect(clock.nodes.length).toBe(made);
    sound.start(clock.currentTime + 0.05, 0, 150);
    clock.run(0.5);
    sound.stop();
    expect(clock.nodes.every(n => n.to <= clock.currentTime + 1e-9 || n.from >= n.to)).toBe(true);
    const then = clock.nodes.length;
    clock.run(1);
    expect(clock.nodes.length).toBe(then);
  });

  it('takes a rate before the sound has begun', () => {
    sound.start(1, 0); // e.g. a chart that begins before its song
    const at = sound.setRate(50);
    clock.run(4);
    clock.check(at + (1 - at) * 2, clock.currentTime);
  });
});
