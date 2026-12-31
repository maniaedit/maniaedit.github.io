/**
 * Sliders and spinners in a mania file, as lazer plays them: a slider is a long note in the column of its x, a spinner
 * goes to a column drawn by lot, and the lot is the same every time. Neither can be edited here.
 */
import { OSU } from '../numbers';
import { readDecimal, readFloat, readInteger, roundHalfEven } from './values';

/** `normal:addition[:index[:volume[:file]]]`; a broken one drops the object. */
export function isSample(text: string | undefined, fields: number = 4): boolean {
  if (!text) return true;
  const split = text.split(':');
  return split.length > 1 && split.slice(0, fields).every((field) => readInteger(field) !== null);
}

export interface Slider {
  /** times the path is travelled */
  spans: number;
  /** px */
  length: number;
}

type Point = readonly [number, number];

/** Null when lazer drops the line. `head` is the place of the object. */
export function readSlider(split: readonly string[], head: Point, whole: (v: number) => number): Slider | null {
  const repeats = readInteger(split[6]);
  if (repeats === null || repeats > OSU.maxRepeats) return null;
  const spans = Math.max(1, repeats);
  let length: number | null = null;
  if (split.length > 7) {
    length = readDecimal(split[7], OSU.maxCoordinate);
    if (length === null) return null;
  }
  if (!isSample(split[10], 2)) return null;
  if (split[9] && !split[9].split('|').slice(0, spans + 1).every((sample) => isSample(sample))) return null;

  // Every place is counted from the head, which is the first one.
  const points: Point[] = [[0, 0]];
  const curves: string[] = [];
  for (const part of (split[5] ?? '').split('|')) {
    if (part === '') return null;
    if (/^\p{L}/u.test(part)) {
      curves.push(part[0]!);
      continue;
    }
    const [x, y] = part.split(':').map((v) => readFloat(v, OSU.maxCoordinate));
    if (x == null || y == null) return null;
    // places before the first letter belong to no curve
    if (curves.length > 0) points.push([whole(x) - head[0], whole(y) - head[1]]);
  }
  return { spans, length: pathLength(points, curves, length) };
}

const same = (a: Point | undefined, b: Point | undefined): boolean => !!a && !!b && a[0] === b[0] && a[1] === b[1];

/**
 * A path is cut or drawn out to the length that is written. It cannot be drawn out when it ends with the same place
 * twice. Without a written length it is as long as its places are apart; for a curve that is an estimate.
 */
function pathLength(points: readonly Point[], curves: readonly string[], written: number | null): number {
  const legs = points.slice(1).map(([x, y], i) => Math.fround(Math.hypot(x - points[i]![0], y - points[i]![1])));
  const own = legs.reduce((sum, leg) => sum + leg, 0);
  if (written === null || written <= 0) return own;
  if (legs.length === 0) return 0;
  // An arc through three places in one line is straight, and so is any curve between two. A place given twice in a row
  // begins a new curve, except at the very end.
  const [, b, c] = points as [Point, Point, Point?];
  const flatArc = curves.at(-1) === 'P' && points.length === 3 && b[1] * c![0] === b[0] * c![1];
  let begin = 0;
  for (let i = 1; i < points.length - 1; i++) if (same(points[i], points[i - 1])) begin = i;
  const straight = curves.at(-1) === 'L' || flatArc || points.length - begin === 2;
  return straight && legs.at(-1) === 0 && written > own ? own : written;
}

/** The numbers of [Difficulty] that decide how these objects turn out. */
export interface Settings {
  drainRate: number;
  circleSize: number;
  overallDifficulty: number;
  approachRate: number;
  sliderMultiplier: number;
}

export function sliderEnd(time: number, { spans, length }: Slider, { sliderMultiplier }: Settings, at: { beatLength: number; sv: number }): number {
  return time + (spans * length) / ((OSU.sliderPxPerBeat * sliderMultiplier * at.sv) / at.beatLength);
}

/** Draws a column for one spinner after the other, in order of time. */
export function spinnerColumns(settings: Settings, keys: number): (finish: boolean, durationMs: number) => number {
  const seed =
    roundHalfEven(Math.fround(settings.drainRate + settings.circleSize)) * 20 +
    Math.trunc(settings.overallDifficulty * 41.2) +
    roundHalfEven(settings.approachRate);
  const next = lots(seed);
  // 7K+1: the first column is only for short spinners with a finish.
  const first = keys === 8 ? 1 : 0;
  return (finish, durationMs) => (keys === 8 && finish && durationMs < 1000 ? 0 : Math.trunc(first + next() * (keys - first)));
}

/** The random numbers of osu!: 0 <= n < 1, always the same ones for a seed. */
function lots(seed: number): () => number {
  let [x, y, z, w] = [seed >>> 0, 842502087, 3579807591, 273326509];
  return () => {
    const t = x ^ (x << 11);
    [x, y, z] = [y, z, w];
    w = (w ^ (w >>> 19) ^ t ^ (t >>> 8)) >>> 0;
    return (w & 0x7fffffff) / 0x80000000;
  };
}
