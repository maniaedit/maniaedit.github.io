/** The arithmetic of loudness and of the wait for the sound. No Web Audio. */
import { SOUND_OUT, WAIT } from '../data/config';
import { clamp } from '../view/edit-view';

/** 0-100 of a slider to a gain. */
export const gainOf = (percent: number): number => clamp(percent, 0, 100) / 100;

/**
 * What the limiter makes of a sample. Up to the knee nothing changes, so the song alone sounds as it is; above it, where
 * a tick falls on a loud place, the sum bends toward 1 and never reaches it.
 */
export function limited(x: number): number {
  const { knee } = SOUND_OUT;
  const a = Math.abs(x);
  return a <= knee ? x : Math.sign(x) * (knee + (1 - knee) * Math.tanh((a - knee) / (1 - knee)));
}
/** The same as a table for a WaveShaperNode, which takes -1 to 1: the input has to be divided by `range` first. */
export function limiterCurve(): Float32Array<ArrayBuffer> {
  const { range, points } = SOUND_OUT;
  const half = (points - 1) / 2; // odd, so that silence stays exact silence
  return Float32Array.from({ length: points }, (_, i) => limited(((i - half) / half) * range));
}

/** The next value in a direction: to the grid first, from a value between two steps. */
export function stepWait(ms: number, direction: 1 | -1): number {
  const at = ms / WAIT.step;
  return clamp((direction > 0 ? Math.floor(at + 1e-6) + 1 : Math.ceil(at - 1e-6) - 1) * WAIT.step, WAIT.min, WAIT.max);
}

/** Watches the reported latency until it stands still. After a start it is 0 or wrong for a while. */
export class Steady {
  private seen: { at: number; ms: number }[] = [];

  /** True when this reading is one that stands still. A lasting 0 does too: the phone says nothing. */
  add(at: number, ms: number): boolean {
    const { steadyMs, sameMs } = WAIT;
    this.seen = this.seen.filter(s => at - s.at <= 4 * steadyMs);
    if (this.seen.some(s => Math.abs(s.ms - ms) > sameMs || !s.ms !== !ms)) this.seen = [];
    this.seen.push({ at, ms });
    return at - this.seen[0]!.at >= steadyMs;
  }
  reset(): void {
    this.seen = [];
  }
}
