/*! Star rating after osu!lazer, (c) ppy Pty Ltd, and .NET, (c) Microsoft Corporation: MIT License, github.com/maniaedit/maniaedit.github.io/blob/main/THIRD-PARTY.md */
/**
 * The star rating of a mania chart without mods, as osu!lazer computes it (ManiaDifficultyCalculator, version 20241007).
 * After its source, step for step, for the last digits depend on the order of the sums.
 */
import { STARS } from '../numbers';
import { roundHalfEven } from '../osu/values';
import type { Note } from '../types';
import { legacySort } from './legacy-sort';

export type RatedNote = Pick<Note, 'col' | 'time' | 'end'>;

const decayed = (strain: number, ms: number, perSecond: number): number => strain * Math.pow(perSecond, ms / 1000);

/** `notes` in the order of their lines in the file: within a chord it matters. */
export function starRating(notes: readonly RatedNote[], keys: number): number {
  const { sectionMs, laneDecay, allDecay, sameMs } = STARS;
  const sorted = inOrder(notes);
  // The last note before the current one in every lane. The first note of the chart is not among them.
  const starts = new Float64Array(keys);
  const ends = new Float64Array(keys).fill(-Infinity);
  const lanes = new Float64Array(keys);
  let lane = 0;
  let all: number = STARS.allStrain;
  let strain = 0;
  let peak = 0;
  const peaks: number[] = [];
  let sectionEnd = 0;

  for (let n = 1; n < sorted.length; n++) {
    const { col, time, end: tail } = sorted[n]!;
    const end = tail ?? time;
    const last = sorted[n - 1]!.time;
    if (n === 1) sectionEnd = Math.ceil(time / sectionMs) * sectionMs;
    while (time > sectionEnd) {
      peaks.push(peak);
      peak = decayed(lane, sectionEnd - last, laneDecay) + decayed(all, sectionEnd - last, allDecay);
      // nothing is left, and will not be before this note: skip the rest of a break of many minutes
      sectionEnd = peak > 0 ? sectionEnd + sectionMs : Math.ceil(time / sectionMs) * sectionMs;
    }

    let held = 1;
    let crossed = false;
    let nearest = Math.abs(end - time);
    for (let c = 0; c < keys; c++) {
      const other = ends[c]!;
      if (other === -Infinity) continue;
      if (time - sameMs > starts[c]!) {
        if (other - sameMs > end) held = STARS.heldFactor;
        if (other - sameMs > time && end - sameMs > other) crossed = true;
      }
      nearest = Math.min(nearest, Math.abs(end - other));
    }

    const since = ends[col] === -Infinity ? time : time - starts[col]!;
    const own = (lanes[col] = decayed(lanes[col]!, since, laneDecay) + STARS.laneStrain * held);
    lane = time - last <= sameMs ? Math.max(lane, own) : own;
    const release = crossed ? 1 / (1 + Math.exp(STARS.releaseSlope * (STARS.releaseMs - nearest))) : 0;
    all = decayed(all, time - last, allDecay) + (1 + release) * held;
    // not the same as `lane + all` in the last digit
    strain += lane + all - strain;
    peak = Math.max(strain, peak);
    starts[col] = time;
    ends[col] = end;
  }

  peaks.push(peak);
  let sum = 0;
  let weight = 1;
  for (const p of Float64Array.from(peaks.filter((p) => p > 0)).sort().reverse()) {
    sum += p * weight;
    weight *= STARS.sectionWeight;
  }
  return sum * STARS.multiplier;
}

/** By time as they stand in the file, then once more by whole ms with a sort that shuffles equal ones. */
function inOrder(notes: readonly RatedNote[]): RatedNote[] {
  const byTime = [...notes].sort((a, b) => a.time - b.time);
  const ms = Int32Array.from(byTime, (n) => roundHalfEven(n.time));
  const order = Int32Array.from(byTime, (_, i) => i);
  // 32 bits: far apart, the difference runs over like lazer's
  legacySort(order, (a, b) => (ms[a]! - ms[b]!) | 0);
  return Array.from(order, (i) => byTime[i]!);
}
