import { SCROLL } from '../numbers';
import type { Note, TimingPoint } from '../types';
import { effectivePoints, type RedLine } from './points';
import { firstIndex } from './search';

/** End of the last note (long notes count to their end), null without notes. */
export function lastNoteTime(notes: Iterable<Note>): number | null {
  let last: number | null = null;
  for (const n of notes) {
    const end = n.end === null ? n.time : Math.max(n.time, n.end);
    if (last === null || end > last) last = end;
  }
  return last;
}

/** Round half to even, as .NET does. */
function roundHalfEven(v: number): number {
  const down = Math.floor(v);
  const rest = v - down;
  if (rest !== 0.5) return Math.round(v);
  return down % 2 === 0 ? down : down + 1;
}

/**
 * The beat length that rules for the longest time, 1000 without red lines. The first red line counts from 0,
 * the last one to the end of the last note, red lines after that not at all. Ties go to the earlier one. They are
 * grouped by rounded lengths, but the answer is never outside of what the red lines really say.
 */
export function mostCommonBeatLength(reds: readonly RedLine[], lastTime: number | null): number {
  const last = lastTime ?? reds.at(-1)?.time ?? 0;
  const total = new Map<number, number>();
  reds.forEach((r, i) => {
    const from = i === 0 ? 0 : r.time;
    const to = i === reds.length - 1 ? last : reds[i + 1]!.time;
    const key = roundHalfEven(r.beatLength * SCROLL.commonBeatLengthSteps) / SCROLL.commonBeatLengthSteps;
    total.set(key, (total.get(key) ?? 0) + (r.time > last ? 0 : to - from));
  });
  let best: number = SCROLL.defaultBeatLength;
  let bestDuration = -Infinity;
  for (const [beatLength, duration] of total) {
    if (duration > bestDuration) [best, bestDuration] = [beatLength, duration];
  }
  if (reds.length === 0) return best;
  const real = reds.map((r) => r.beatLength);
  return Math.min(real.reduce((a, b) => Math.max(a, b)), Math.max(real.reduce((a, b) => Math.min(a, b)), best));
}

/** ms (at speed 1) that fit on the screen at a scroll speed setting. */
export const scrollTimeRange = (scrollSpeed: number): number => SCROLL.maxTimeRangeMs / scrollSpeed;

/**
 * Positions of the play view. A position is measured in "ms at speed 1": with a time range R on L px, something
 * at time t is (positionAt(t) - positionAt(now)) / R * L px away from the judgement line. Heads, tails and
 * measure lines all use it. It never decreases with time.
 */
export class ScrollModel {
  readonly commonBeatLength: number;
  /** start times, speeds from there on, and positions there; speeds[0] also holds before times[0] */
  readonly times: Float64Array;
  readonly speeds: Float64Array;
  readonly positions: Float64Array;

  constructor(
    points: readonly TimingPoint[],
    lastTime: number | null,
    /** speed of a chart where no point counts: its SliderMultiplier */
    pointless: number = 1,
  ) {
    const { reds, svs } = effectivePoints(points);
    this.commonBeatLength = mostCommonBeatLength(reds, lastTime);

    const times: number[] = [];
    const speeds: number[] = [];
    let red = 0;
    let at = 0;
    while (red < reds.length || at < svs.length) {
      const time = Math.min(reds[red]?.time ?? Infinity, svs[at]?.time ?? Infinity);
      if (lastTime !== null && time > lastTime) break; // nothing changes after the last note
      if (reds[red]?.time === time) red++;
      if (svs[at]?.time === time) at++;
      const beatLength = reds[red - 1]?.beatLength ?? SCROLL.defaultBeatLength;
      const speed = ((svs[at - 1]?.sv ?? 1) * this.commonBeatLength) / beatLength;
      if (speed === speeds.at(-1)) continue;
      times.push(time);
      speeds.push(speed);
    }
    if (times.length === 0) {
      times.push(0);
      speeds.push(pointless);
    }

    this.times = Float64Array.from(times);
    this.speeds = Float64Array.from(speeds);
    this.positions = new Float64Array(times.length);
    for (let i = 1; i < times.length; i++) {
      this.positions[i] = this.positions[i - 1]! + (times[i]! - times[i - 1]!) * speeds[i - 1]!;
    }
  }

  private indexAt(time: number): number {
    return Math.max(0, firstIndex(this.times.length, i => this.times[i]! > time) - 1);
  }

  speedAt(time: number): number {
    return this.speeds[this.indexAt(time)]!;
  }

  positionAt(time: number): number {
    const i = this.indexAt(time);
    return this.positions[i]! + (time - this.times[i]!) * this.speeds[i]!;
  }

  /** The time at a position. */
  timeAt(position: number): number {
    const i = Math.max(0, firstIndex(this.positions.length, k => this.positions[k]! > position) - 1);
    return this.times[i]! + (position - this.positions[i]!) / this.speeds[i]!;
  }

  /**
   * The times on screen: positions from `behind` before to `ahead` after the one at `now`. Everything with
   * from <= time <= to is visible, nothing else is, apart from a hair of slack at the edges.
   */
  visibleRange(now: number, ahead: number, behind: number): { from: number; to: number } {
    const p = this.positionAt(now);
    const slack = SCROLL.positionSlack * (1 + Math.abs(p) + ahead + behind);
    return {
      from: Math.min(now, this.timeAt(p - behind - slack)),
      to: Math.max(now, this.timeAt(p + ahead + slack)),
    };
  }
}

/** The model for a chart; gives back `previous` as long as the edit in between did not change scrolling. */
export class ScrollCache {
  private points: readonly TimingPoint[] | null = null;
  private lastTime: number | null = null;
  private model: ScrollModel | null = null;

  constructor(private readonly pointless: number = 1) {}

  get(points: readonly TimingPoint[], lastTime: number | null): ScrollModel {
    if (!this.model || points !== this.points || lastTime !== this.lastTime) {
      this.model = new ScrollModel(points, lastTime, this.pointless);
      this.points = points;
      this.lastTime = lastTime;
    }
    return this.model;
  }
}
