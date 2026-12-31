/** An opened file and the difficulties being edited in it. No DOM. */
import type { OsuDoc } from '../core/osu';
import { isUntouched, parseOsu, writeOsu } from '../core/osu';
import { renderNotes } from '../core/osu/render';
import type { Note } from '../core/types';
import { ChartDoc, NoteIndex, ScrollCache, SnapGrid } from '../core/time';
import { type Difficulty, exportOsz, nameOf, openOsz, type OszSet, readEntry } from '../core/zip';
import { EDIT } from '../data/config';
import { EditView, type Fixed } from '../view/edit-view';
import type { PlayChart } from '../view/play-draw';
import { bpmRange, countChanges, marksOf, linesOf, measureCounter, omittedLines, onKeptLines } from './notes';

/** An edited chart as it is kept: its text, and the line of the opened file each note stands for. */
export interface KeptChart {
  bytes: Uint8Array;
  /** missing in records of the first builds */
  lines?: (number | null)[];
}

export class OpenChart {
  readonly chart: ChartDoc;
  readonly grid: SnapGrid;
  readonly view: EditView;
  readonly measureAt: (time: number) => number;
  readonly marks;
  readonly editable: boolean;
  /** sliders and spinners of the file, as lazer plays them */
  readonly fixed: readonly Fixed[];
  private readonly scrolls: ScrollCache;
  private readonly omitted: Set<number>;
  private songMs = 0;

  readonly doc: OsuDoc;

  constructor(
    readonly diff: Difficulty,
    /** the text kept from last time, if there is one */
    kept?: KeptChart,
  ) {
    const doc = (this.doc = diff.doc!);
    const { points, keys } = doc.chart;
    const notes = kept ? onKeptLines(doc.chart.notes, parseOsu(kept.bytes).chart.notes, kept.lines) : doc.chart.notes;
    this.editable = doc.readOnly.length === 0;
    this.chart = new ChartDoc({ points, notes }, undefined, doc.chart.notes);
    this.grid = new SnapGrid(points);
    this.measureAt = measureCounter(this.grid);
    this.marks = marksOf(points);
    this.omitted = omittedLines(doc);
    this.fixed = doc.issues.flatMap(i => (i.time !== null && i.col !== null ? [{ col: i.col, time: i.time, end: i.end }] : []));
    this.scrolls = new ScrollCache(doc.sliderMultiplier);
    const beat = bpmRange(points, this.lastTime).common;
    this.view = new EditView(this.chart, this.grid, keys, beat, 0, 1, this.fixed);
    this.updateRange();
    this.view.jump(this.firstTime);
  }

  /** Of everything lazer plays, whether it can be edited here or not. */
  private get lastTime(): number | null {
    const ends = [this.chart.notes.lastTime(), ...this.fixed.map(f => f.end ?? f.time)].filter(t => t !== null);
    return ends.length ? ends.reduce((a, b) => Math.max(a, b)) : null;
  }
  private get firstTime(): number {
    const first = this.fixed.reduce((t, f) => Math.min(t, f.time), this.chart.notes.sorted[0]?.time ?? Infinity);
    return first === Infinity ? 0 : first;
  }

  setSongLength(ms: number): void {
    this.songMs = ms;
    this.updateRange();
  }
  /** Where the view may go: from 0 (or an earlier first note) to the end of the song (or a later last note). */
  updateRange(): void {
    const last = this.lastTime ?? 0;
    const tail = this.songMs ? 0 : EDIT.tailBeats * this.view.beat;
    this.view.setRange(Math.min(0, this.firstTime), Math.max(this.songMs, last + tail));
  }
  get endTime(): number {
    return Math.max(this.songMs, this.lastTime ?? 0);
  }

  playChart(): PlayChart {
    const { notes, points } = this.chart;
    const last = this.lastTime;
    const others = this.fixed.map((f, i): Note => ({ ...f, id: -1 - i, line: null }));
    return {
      lanes: this.doc.chart.keys,
      notes: others.length ? new NoteIndex([...notes.sorted, ...others]) : notes,
      scroll: this.scrolls.get(points, last),
      measures: this.grid.playMeasures(this.firstTime, last ?? this.endTime, this.omitted),
    };
  }

  /** For export: read back and compared before it is handed out. */
  bytes(): Uint8Array {
    return writeOsu(this.doc, this.chart.notes.sorted);
  }
  /** The same bytes without the check, a quarter of the work: for autosaving between two taps. */
  draft(): KeptChart {
    const { sorted } = this.chart.notes;
    return { bytes: renderNotes(this.doc, sorted), lines: linesOf(sorted) };
  }
  /** Compared with the file that was opened, not with the last visit. */
  changes(): { added: number; removed: number } {
    return countChanges(this.doc.chart.notes, this.chart.notes.sorted);
  }
  get untouched(): boolean {
    return isUntouched(this.doc, this.chart.notes.sorted);
  }
}

export class Song {
  readonly set: OszSet;
  readonly charts = new Map<number, OpenChart>();

  constructor(
    readonly name: string,
    readonly bytes: Uint8Array,
    readonly key: string,
    kept: ReadonlyMap<number, KeptChart> = new Map(),
  ) {
    this.set = openOsz(bytes);
    for (const [index, b] of kept) {
      const diff = this.set.difficulties.find(d => d.entry.index === index);
      if (diff?.doc) this.charts.set(index, new OpenChart(diff, b));
    }
  }

  chart(index: number): OpenChart {
    let c = this.charts.get(index);
    if (!c) {
      const diff = this.set.difficulties.find(d => d.entry.index === index);
      if (!diff?.doc) throw new RangeError(`no chart ${index}`);
      c = new OpenChart(diff);
      this.charts.set(index, c);
    }
    return c;
  }

  /** Goes up with every edit of any difficulty: compare it to know whether something changed. */
  get revision(): number {
    let sum = 0;
    for (const c of this.charts.values()) sum += c.chart.revision;
    return sum;
  }

  /** Every difficulty that differs from the opened file. */
  private edited(): [number, OpenChart][] {
    return [...this.charts].filter(([, c]) => {
      if (c.untouched) return false;
      const { added, removed } = c.changes();
      return added > 0 || removed > 0;
    });
  }
  /** What to keep of them on the phone, by place in the archive. */
  drafts(): Map<number, KeptChart> {
    return new Map(this.edited().map(([index, c]) => [index, c.draft()]));
  }

  /** What exporting would change, per difficulty. */
  summary(): { index: number; name: string; added: number; removed: number }[] {
    const list = [];
    for (const d of this.set.difficulties) {
      const { index } = d.entry;
      const change = this.charts.get(index)?.changes();
      if (!change) continue;
      if (change.added || change.removed) list.push({ index, name: d.doc!.info.difficulty, ...change });
    }
    return list;
  }

  /** The new file, opened again and compared before anyone gets it. */
  export(): Uint8Array {
    const edited = new Map(this.edited().map(([index, c]) => [index, c.bytes()]));
    const out = exportOsz(this.set, edited);
    if (out === this.bytes) return out;
    const again = openOsz(out);
    const same = again.zip.entries.length === this.set.zip.entries.length && again.zip.entries.every((e, i) => {
      const was = this.set.zip.entries[i]!;
      const now = edited.get(i);
      return e.name === nameOf(this.set, was) && (now ? equal(readEntry(e), now) : e.crc === was.crc && equal(e.packed, was.packed));
    });
    if (!same) throw new Error('export differs');
    return out;
  }
}

function equal(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false;
  return true;
}
