/** Small calculations about a chart that the screens need. No DOM. */
import type { Note, TimingPoint } from '../core/types';
import type { OsuDoc } from '../core/osu';
import { effectivePoints, mostCommonBeatLength, type SnapGrid } from '../core/time';
import { GRID, OSU, RATE } from '../core/numbers';
import type { Mark } from '../view/edit-draw';

const placeOf = (n: Note): string => `${n.col}:${n.time}:${n.end}`;
const keyOf = (n: Note): string => `${placeOf(n)}:${n.line}`;

/**
 * How two sets of notes of one file differ: a moved note is one added and one removed. So is a note in the same place
 * that is not on its line any more, because that one has lost its hitsound.
 */
export function countChanges(before: readonly Note[], after: readonly Note[]): { added: number; removed: number } {
  const left = new Map<string, number>();
  for (const n of before) left.set(keyOf(n), (left.get(keyOf(n)) ?? 0) + 1);
  let added = 0;
  for (const n of after) {
    const have = left.get(keyOf(n)) ?? 0;
    if (have > 0) left.set(keyOf(n), have - 1);
    else added++;
  }
  let removed = 0;
  for (const n of left.values()) removed += n;
  return { added, removed };
}

const inPlace = (a: Note, b: Note): number =>
  a.time - b.time || a.col - b.col || (a.end ?? -Infinity) - (b.end ?? -Infinity) || (a.line ?? Infinity) - (b.line ?? Infinity) || 0;

/** The line of the opened file each note stands for, null for a new one: kept with the text of an edited chart. */
export const linesOf = (notes: readonly Note[]): (number | null)[] => [...notes].sort(inPlace).map(n => n.line);

/**
 * The notes of a chart kept from last time, on the lines of the opened file. Moved and mirrored notes find theirs only
 * through the kept `lines`; a record without them (or with others than this file has) falls back on the places.
 */
export function onKeptLines(file: readonly Note[], kept: readonly Note[], lines: readonly (number | null)[] | undefined): Note[] {
  const own = lines?.filter(l => l !== null) ?? [];
  const known = new Set(file.map(n => n.line));
  if (lines?.length !== kept.length || new Set(own).size !== own.length || !own.every(l => known.has(l))) return onFileLines(file, kept);
  // The lines within the kept text say nothing about the opened file, so they are no part of the order.
  return kept.map(n => ({ ...n, line: null })).sort(inPlace).map((n, i) => ({ ...n, line: lines[i]! }));
}

/**
 * Without kept lines. The app changes places only, so a note in the place of one of the file is that note; also where
 * its end changed, or its time by the 1 ms of ChartDoc.goneNote().
 */
export function onFileLines(file: readonly Note[], kept: readonly Note[]): Note[] {
  const free = new Set(file);
  const byHead = new Map<string, Note[]>();
  for (const n of file) byHead.set(`${n.col}:${n.time}`, [...(byHead.get(`${n.col}:${n.time}`) ?? []), n]);
  const out = kept.map(n => ({ ...n, line: null as number | null }));
  const take = (shift: number, sameEnd: boolean): void => {
    for (const n of out) {
      if (n.line !== null) continue;
      const was = byHead.get(`${n.col}:${n.time + shift}`)?.find(f => free.has(f) && (!sameEnd || f.end === n.end));
      if (!was) continue;
      free.delete(was);
      n.line = was.line;
    }
  };
  take(0, true);
  take(0, false);
  take(GRID.onGridMs, false);
  take(-GRID.onGridMs, false);
  return out;
}

const bpmText = (beatLength: number): string => String(Math.round((60_000 / beatLength) * 100) / 100);

/** "150" or "150–180"; '' without a red line. */
export function bpmRange(points: readonly TimingPoint[], lastTime: number | null): { text: string; common: number } {
  const { reds } = effectivePoints(points);
  const common = mostCommonBeatLength(reds, lastTime);
  const inside = reds.filter((r, i) => i === 0 || lastTime === null || r.time <= lastTime).map(r => r.beatLength);
  if (inside.length === 0) return { text: '', common };
  const slow = bpmText(Math.max(...inside));
  const fast = bpmText(Math.min(...inside));
  return { text: slow === fast ? slow : `${slow}–${fast}`, common };
}

/** BPM and SV changes as labels, in order of time. */
export function marksOf(points: readonly TimingPoint[]): Mark[] {
  const { reds, svs } = effectivePoints(points);
  const marks: Mark[] = reds.map(r => ({ time: r.time, text: bpmText(r.beatLength), bpm: true }));
  let sv = 1;
  for (const s of svs) {
    if (s.sv !== sv) marks.push({ time: s.time, text: `×${Math.round(s.sv * 100) / 100}`, bpm: false });
    sv = s.sv;
  }
  return marks.sort((a, b) => a.time - b.time || Number(a.bpm) - Number(b.bpm));
}

/** Number of the measure a time is in, counted from 1 at the first red line, on through later red lines. */
export function measureCounter(grid: SnapGrid): (time: number) => number {
  const first: number[] = [];
  let count = 0;
  for (const s of grid.sections) {
    first.push(count);
    if (s.end !== Infinity) count += Math.floor(Math.max(0, (s.end - GRID.seamMs - s.time) / s.beatLength) / s.meter) + 1;
  }
  return time => {
    const s = grid.sectionAt(time);
    return first[s.index]! + Math.floor((time - s.time) / (s.beatLength * s.meter) + 1e-6) + 1;
  };
}

/** Lines of red lines whose first measure line is switched off (effects bit 3). */
export function omittedLines(doc: OsuDoc): Set<number> {
  const out = new Set<number>();
  for (const p of doc.chart.points) {
    if (!p.uninherited) continue;
    const range = doc.lines[p.line];
    if (!range) continue;
    const effects = new TextDecoder().decode(doc.source.subarray(range.start, range.end)).split(',')[7];
    if (effects && parseInt(effects, 10) & OSU.effectBits.omitFirstBar) out.add(p.line);
  }
  return out;
}

export function clockText(ms: number, digits = 3): string {
  const sign = ms < 0 ? '-' : '';
  const v = Math.floor(Math.abs(ms) + 1e-6);
  const main = `${sign}${Math.floor(v / 60_000)}:${String(Math.floor(v / 1000) % 60).padStart(2, '0')}`;
  return digits ? `${main}.${String(v % 1000).padStart(3, '0')}` : main;
}

/** 75 -> "0.75x" */
export const rateText = (rate: number): string => `${(rate / RATE.one).toFixed(2)}x`;

/**
 * What a typed time means, in ms: "1:23.456", "01:23:456" as lazer copies it, "83456" ms, "83.456" s. A number pad has
 * no colon, so any sign will do between the parts, and "1.23" is a minute and 23 seconds. Null when it is no time.
 */
export function parseClock(text: string): number | null {
  const t = text.trim().replace(/[:.,\s]+$/, '');
  if (!/^\d+(?:[:.,\s]+\d+){0,2}$/.test(t)) return null;
  const parts = t.split(/[:.,\s]+/);
  const point = /[.,]\d+$/.test(t);
  const fraction = (s: string): number => (point ? Number(`0.${s}`) * 1000 : Number(s));
  const [a, b, c] = parts as [string, string?, string?];
  let ms: number;
  if (b === undefined) ms = Number(a);
  else if (c === undefined && point && !(b.length === 2 && Number(b) < 60)) ms = Number(a) * 1000 + fraction(b);
  else if (Number(b) > 59 || (c !== undefined && fraction(c) > 999)) return null;
  else ms = Number(a) * 60_000 + Number(b) * 1000 + (c === undefined ? 0 : fraction(c));
  return Math.round(ms);
}

/** Original name with a suffix, always .osz. */
export function exportName(name: string, suffix: string, maxChars: number): string {
  const base = name
    .replace(/\.(osz|olz|zip)$/i, '')
    .replace(/\.(osz|olz)$/i, '')
    .replace(/[\\/:*?"<>|\u0000-\u001f]/g, '_')
    .trim()
    .slice(0, maxChars);
  const again = new RegExp(`${suffix}(\\d*)$`).exec(base);
  const next = again ? base.slice(0, again.index) + suffix + (Number(again[1] || 1) + 1) : base + suffix;
  return `${next || `chart${suffix}`}.osz`;
}
