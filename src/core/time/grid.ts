import { GRID, OSU, SCROLL } from '../numbers';
import type { TimingPoint } from '../types';
import { effectivePoints } from './points';
import { firstIndex } from './search';

export type Divisor = (typeof GRID.divisors)[number];

/** The stretch one red line rules. The first one also rules everything before it. */
export interface Section {
  index: number;
  /** time of the red line: beat 0 */
  time: number;
  /** time of the next red line, Infinity for the last section */
  end: number;
  beatLength: number;
  meter: number;
  line: number;
}

export interface Tick {
  section: number;
  /** ticks since the red line, in units of beat / div; negative before the first red line */
  n: number;
  div: Divisor;
  /** ms, not rounded: for drawing and metronome sounds */
  exact: number;
  /** ms, integer: the time a note placed here gets */
  time: number;
  /** reduced denominator of the place within the beat, the key of GRID.colors */
  role: Divisor;
  /** first beat of a measure */
  measure: boolean;
}

/** One tap row: every time from `from` (inclusive) to `to` (exclusive) belongs to it, on the grid or not. */
export interface Row {
  tick: Tick;
  from: number;
  to: number;
}

/** What a place in the music is as a time: exact, and as a note there gets it. */
export type Place = Pick<Tick, 'exact' | 'time'>;

/** The beats a section counts for. A red line a little off the beat counts as on it, so that rows copied across it stay rows. */
function beatsIn(s: Section): number {
  const beats = (s.end - s.time) / s.beatLength;
  const near = Math.round(beats * 4) / 4;
  return Math.abs(near - beats) <= GRID.seamBeats ? near : Math.round(beats * GRID.finest) / GRID.finest;
}

const gcd = (a: number, b: number): number => (b === 0 ? a : gcd(b, a % b));
const mod = (a: number, b: number) => ((a % b) + b) % b;

export const tickColor = (role: Divisor): string => GRID.colors[role];

export class SnapGrid {
  readonly sections: readonly Section[];
  /** false = there is no red line, the one section is a stand-in */
  readonly timed: boolean;
  /** beats from the first red line to each of them */
  private readonly beat0: readonly number[];

  constructor(points: readonly TimingPoint[]) {
    const { reds } = effectivePoints(points);
    this.timed = reds.length > 0;
    if (!this.timed) reds.push({ time: 0, beatLength: SCROLL.defaultBeatLength, meter: OSU.defaultMeter, line: -1 });
    this.sections = reds.map((r, index) => ({
      index,
      time: r.time,
      end: reds[index + 1]?.time ?? Infinity,
      beatLength: r.beatLength,
      meter: r.meter,
      line: r.line,
    }));
    // A red line that is over at once (an absurd BPM for 1 ms, to make the scroll jump) is no part of the music: no beats.
    let sum = 0;
    let music: Section | undefined;
    this.beat0 = this.sections.map(s => {
      const at = sum;
      const beats = music && s.end - s.time <= GRID.seamBeats * music.beatLength ? 0 : beatsIn(s);
      if (beats >= 1) music = s;
      sum += beats;
      return at;
    });
  }

  /** The section in force at a time (the first one for times before every red line). */
  sectionAt(time: number): Section {
    const i = firstIndex(this.sections.length, k => this.sections[k]!.time > time);
    return this.sections[Math.max(0, i - 1)]!;
  }

  /**
   * Tick n of a section. The time is always computed from n, and n/div is reduced first, so the same place in
   * the music gets the same ms whichever snap is chosen.
   */
  tick(sectionIndex: number, n: number, div: Divisor): Tick {
    const s = this.sections[sectionIndex]!;
    const g = gcd(Math.abs(n), div);
    const role = (div / g) as Divisor;
    const exact = s.time + ((n / g) * s.beatLength) / role;
    return { section: s.index, n: n + 0, div, exact, time: Math.floor(exact), role, measure: mod(n, div * s.meter) === 0 };
  }

  /** Row steps of a section: 1, or more where the beat is so short that rows would be unusable. */
  private stride(s: Section, div: Divisor): number {
    const spacing = s.beatLength / div;
    if (spacing >= GRID.minRowMs) return 1;
    for (let k = 2; k <= div; k++) if (div % k === 0 && spacing * k >= GRID.minRowMs) return k;
    return div * Math.ceil(GRID.minRowMs / s.beatLength);
  }

  /** Largest usable n of a section: the last tick that is not already the next red line. */
  private lastN(s: Section, div: Divisor): number {
    if (s.end === Infinity) return Infinity;
    const step = this.stride(s, div);
    const last = Math.floor(((s.end - GRID.seamMs - s.time) * div) / s.beatLength / step) * step;
    return Math.max(0, last);
  }

  private firstN(s: Section): number {
    return s.index === 0 ? -Infinity : 0;
  }

  /** The tick closest to a time. */
  nearest(time: number, div: Divisor): Tick {
    const s = this.sectionAt(time);
    const step = this.stride(s, div);
    const raw = Math.round(((time - s.time) * div) / s.beatLength / step) * step;
    const n = Math.min(this.lastN(s, div), Math.max(this.firstN(s), raw));
    const own = this.tick(s.index, n, div);
    if (s.index + 1 === this.sections.length) return own;
    const next = this.tick(s.index + 1, 0, div);
    return Math.abs(next.exact - time) <= Math.abs(own.exact - time) ? next : own;
  }

  /** The tick `rows` rows later (or earlier), across red lines. */
  step(tick: Tick, rows: number): Tick {
    let index = tick.section;
    let n = tick.n;
    const div = tick.div;
    let left = rows;
    for (;;) {
      const s = this.sections[index]!;
      const step = this.stride(s, div);
      const target = n + left * step;
      const last = this.lastN(s, div);
      if (target > last) {
        left -= (last - n) / step + 1;
        index++;
        n = 0;
      } else if (target < this.firstN(s)) {
        left += n / step + 1;
        index--;
        n = this.lastN(this.sections[index]!, div);
      } else {
        return this.tick(index, target, div);
      }
    }
  }

  /** The row a time falls in. Rows leave no gaps, so a note off the grid is always in exactly one. */
  rowAt(time: number, div: Divisor): Row {
    return this.rowOf(this.nearest(time, div));
  }

  rowOf(tick: Tick): Row {
    return {
      tick,
      from: (this.step(tick, -1).exact + tick.exact) / 2,
      to: (tick.exact + this.step(tick, 1).exact) / 2,
    };
  }

  /** All ticks with from <= exact <= to, in order. */
  ticks(from: number, to: number, div: Divisor): Tick[] {
    const out: Tick[] = [];
    if (!(from <= to)) return out;
    for (let i = this.sectionAt(from).index; i < this.sections.length; i++) {
      const s = this.sections[i]!;
      if (i > 0 && s.time > to) break;
      const step = this.stride(s, div);
      const first = Math.max(this.firstN(s), Math.floor(((from - s.time) * div) / s.beatLength / step) * step);
      const last = this.lastN(s, div);
      for (let n = first; n <= last; n += step) {
        const t = this.tick(i, n, div);
        if (t.exact > to) break;
        if (t.exact >= from) out.push(t);
      }
    }
    return out;
  }

  /** Measure lines with from <= time <= to. */
  measures(from: number, to: number): Tick[] {
    const out: Tick[] = [];
    if (!(from <= to)) return out;
    for (let i = this.sectionAt(from).index; i < this.sections.length; i++) {
      const s = this.sections[i]!;
      if (i > 0 && s.time > to) break;
      // measures are thinned like rows are: only beats shorter than minRowMs are affected
      const step = Math.max(1, Math.ceil(GRID.minRowMs / (s.meter * s.beatLength))) * s.meter;
      const first = Math.max(this.firstN(s), Math.floor((from - s.time) / s.beatLength / step) * step);
      const last = s.end === Infinity ? Infinity : Math.max(0, (s.end - GRID.seamMs - s.time) / s.beatLength);
      for (let n = first; n <= last; n += step) {
        const t = this.tick(i, n, 1);
        if (t.exact > to) break;
        if (t.exact >= from) out.push(t);
      }
    }
    return out;
  }

  /**
   * All measure lines of the play view: from the first red line or 0 on, whichever is later (earlier than 0 only if
   * a note is), to one measure past the last note. A red line before that start begins with the first measure from
   * there on. Without a red line there are none. `omitFirst` holds the `line` of red lines that leave their first one out.
   */
  playMeasures(firstHead: number, lastTime: number, omitFirst?: ReadonlySet<number>): Tick[] {
    if (!this.timed) return [];
    const last = this.sections.at(-1)!;
    const start = Math.min(0, firstHead);
    const all = this.measures(Math.max(this.sections[0]!.time, start), lastTime + 1 + last.beatLength * last.meter);
    const seen = new Set<number>();
    return all.flatMap((t) => {
      const first = !seen.has(t.section);
      seen.add(t.section);
      return first && omitFirst?.has(this.sections[t.section]!.line) ? this.seamMeasure(t) : [t];
    });
  }

  /** The measure line of the section before that falls on a red line (or up to seamMs before it) which leaves its own out. */
  private seamMeasure(red: Tick): Tick[] {
    const before = red.n === 0 ? this.sections[red.section - 1] : undefined;
    if (!before) return [];
    const bar = before.beatLength * before.meter;
    const k = Math.floor((red.exact - before.time + SCROLL.barSlackMs) / bar);
    const t = this.tick(before.index, k * before.meter, 1);
    return k > 0 && t.exact > red.exact - GRID.seamMs ? [t] : [];
  }

  // ---- beats, counted from the first red line on through all the others: what is copied keeps its place in them ----
  beatOf(tick: Tick): number {
    return this.beatIn(tick.section, tick.n / tick.div);
  }
  /** Of a time in a file: its snap if it is on one, for the ms there is rounded. */
  beatAt(time: number): number {
    const s = this.sectionAt(time);
    if (s.end - time < GRID.seamMs) return this.beat0[s.index + 1]!;
    const tick = this.snapOf(time);
    return tick ? this.beatOf(tick) : this.beatIn(s.index, (time - s.time) / s.beatLength);
  }
  /** Never past the next red line, which may count as a little earlier than it is. */
  private beatIn(section: number, beats: number): number {
    return Math.min(this.beat0[section]! + beats, this.beat0[section + 1] ?? Infinity);
  }
  /** The other way round. On any snap it is the time of that tick, else the beats as they are. */
  placeOf(beat: number): Place {
    const i = Math.max(0, firstIndex(this.sections.length, k => this.beat0[k]! > beat + 1e-6) - 1);
    const s = this.sections[i]!;
    const local = beat - this.beat0[i]!;
    const n = Math.round(local * GRID.finest);
    if (Math.abs(local - n / GRID.finest) < 1e-6) return this.tick(i, n, GRID.finest as Divisor);
    const exact = s.time + local * s.beatLength;
    return { exact, time: Math.floor(exact + 1e-6) };
  }

  /** The coarsest snap a time sits on, or null when it is off the grid. */
  snapOf(time: number): Tick | null {
    for (const div of GRID.divisors) {
      const t = this.nearest(time, div);
      if (Math.abs(t.exact - time) < GRID.onGridMs) return t;
    }
    return null;
  }
}
