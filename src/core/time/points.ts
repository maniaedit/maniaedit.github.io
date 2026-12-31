import { OSU, SCROLL } from '../numbers';
import type { TimingPoint } from '../types';
import { firstIndex } from './search';

/** A red line as it takes effect. */
export interface RedLine {
  time: number;
  beatLength: number;
  meter: number;
  /** `line` of the TimingPoint it came from */
  line: number;
}

/** SV from `time` on. A red line sets it back to 1, but a line that changes nothing makes no point. */
export interface SvPoint {
  time: number;
  sv: number;
}

export interface EffectivePoints {
  reds: RedLine[];
  svs: SvPoint[];
}

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

/** SV written in a point: negative = percentage, everything else (positive, 0, NaN) = 1. Holds for red lines as well. */
export function svOf(p: TimingPoint): number {
  return p.beatLength < 0 && p.scrolls !== false ? clamp(100 / -p.beatLength, SCROLL.minSV, SCROLL.maxSV) : 1;
}

/** SV for the length of sliders: other limits, and the ruleset does not matter. */
const sliderSvOf = (p: TimingPoint): number =>
  p.beatLength < 0 ? clamp(100 / -p.beatLength, OSU.minSliderSV, OSU.maxSliderSV) : 1;

/** Points lazer cannot read: their line has no effect at all. */
function readable(p: TimingPoint): boolean {
  if (!(Math.abs(p.time) <= OSU.maxNumber)) return false;
  if (Number.isNaN(p.beatLength)) return !p.uninherited;
  return Math.abs(p.beatLength) <= OSU.maxNumber;
}

/** Consecutive lines of one time. */
interface Group {
  time: number;
  /** the first red line */
  red: TimingPoint | undefined;
  /** the line that decides SV: the last green one, else the first red one */
  decides: TimingPoint;
}

function groupsOf(points: readonly TimingPoint[]): Group[] {
  const inFileOrder = points.filter(readable).sort((a, b) => a.line - b.line);
  const groups: Group[] = [];
  for (let i = 0; i < inFileOrder.length; ) {
    const time = inFileOrder[i]!.time;
    let red: TimingPoint | undefined;
    let green: TimingPoint | undefined;
    for (; i < inFileOrder.length && inFileOrder[i]!.time === time; i++) {
      const p = inFileOrder[i]!;
      if (!p.uninherited) green = p;
      else red ??= p;
    }
    groups.push({ time, red, decides: (green ?? red)! });
  }
  return groups;
}

/**
 * SV points sorted by time. Lazer leaves a group out that repeats what is in force at its time among the groups read
 * so far, SV and `flag` both. That matters where lines are out of order, and before the first point: the first one
 * that counts also rules everything before it.
 */
function changes(groups: readonly Group[], svIn: (p: TimingPoint) => number, flagOf: (p: TimingPoint) => boolean): SvPoint[] {
  const out: (SvPoint & { flag: boolean })[] = [];
  for (const { time, decides } of groups) {
    const next = { time, sv: svIn(decides), flag: flagOf(decides) };
    const at = firstIndex(out.length, i => out[i]!.time > time);
    const inForce = out[at - 1] ?? { time: -Infinity, sv: 1, flag: false };
    if (inForce.sv === next.sv && inForce.flag === next.flag) continue;
    if (inForce.time === time) out[at - 1] = next;
    else out.splice(at, 0, next);
  }
  return out.map(({ time, sv }) => ({ time, sv }));
}

/**
 * What the lines of [TimingPoints] amount to, sorted by time, at most one red line and one SV per time.
 *
 * The last green line of a group decides SV and beats any red line, wherever it stands in the group; without a green
 * line the red line sets SV to 1; of several red lines the first counts. If the same time comes back later in an
 * unsorted file, the later group wins.
 */
export function effectivePoints(points: readonly TimingPoint[]): EffectivePoints {
  const groups = groupsOf(points);
  const reds = new Map<number, RedLine>();
  for (const { time, red } of groups) {
    if (!red) continue;
    reds.set(time, {
      time,
      beatLength: clamp(red.beatLength, SCROLL.minBeatLength, SCROLL.maxBeatLength),
      meter: red.meter >= 1 ? Math.floor(red.meter) : OSU.defaultMeter,
      line: red.line,
    });
  }
  return { reds: [...reds.values()].sort((a, b) => a.time - b.time), svs: changes(groups, svOf, p => p.kiai === true) };
}

/** Beat length and SV that decide how long a slider starting at a time is. Unlike scrolling, the first red line also rules what is before it. */
export function sliderPace(points: readonly TimingPoint[]): (time: number) => { beatLength: number; sv: number } {
  const { reds } = effectivePoints(points);
  const svs = changes(groupsOf(points), sliderSvOf, p => Number.isNaN(p.beatLength));
  const last = <T extends { time: number }>(list: readonly T[], time: number): T | undefined =>
    list[firstIndex(list.length, i => list[i]!.time > time) - 1];
  return time => ({
    beatLength: (last(reds, time) ?? reds[0])?.beatLength ?? SCROLL.defaultBeatLength,
    sv: last(svs, time)?.sv ?? 1,
  });
}
