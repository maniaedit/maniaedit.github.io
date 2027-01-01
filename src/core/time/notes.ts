import type { Note } from '../types';
import { firstIndex } from './search';

const endOf = (n: Note) => (n.end === null ? n.time : Math.max(n.time, n.end));

/** Notes sorted by time, for lookups. Notes are never changed in place: replace them. */
class Lane {
  readonly notes: Note[] = [];
  /** latest end of notes[0..i]; rebuilt from `clean` on when asked for */
  private maxEnd: number[] = [];
  private clean = 0;

  private indexOf(note: Note): number {
    let i = this.firstFrom(note.time);
    while (i < this.notes.length && this.notes[i]!.time === note.time && this.notes[i]!.id !== note.id) i++;
    return i;
  }

  firstFrom(time: number): number {
    return firstIndex(this.notes.length, i => this.notes[i]!.time >= time);
  }

  add(note: Note): void {
    const i = firstIndex(this.notes.length, k => {
      const o = this.notes[k]!;
      return o.time > note.time || (o.time === note.time && (o.col - note.col || o.id - note.id) > 0);
    });
    this.notes.splice(i, 0, note);
    this.clean = Math.min(this.clean, i);
  }

  remove(note: Note): void {
    const i = this.indexOf(note);
    if (this.notes[i]?.id !== note.id) return;
    this.notes.splice(i, 1);
    this.clean = Math.min(this.clean, i);
  }

  load(notes: Note[]): void {
    this.notes.length = 0;
    for (const n of notes) this.notes.push(n);
    this.notes.sort((a, b) => a.time - b.time || a.col - b.col || a.id - b.id);
    this.clean = 0;
  }

  private ends(): number[] {
    const m = this.maxEnd;
    m.length = this.notes.length;
    for (let i = this.clean; i < m.length; i++) m[i] = Math.max(i > 0 ? m[i - 1]! : -Infinity, endOf(this.notes[i]!));
    this.clean = m.length;
    return m;
  }

  /** Notes of which any part is in from..to (both inclusive). */
  touching(from: number, to: number): Note[] {
    const ends = this.ends();
    const out: Note[] = [];
    for (let i = firstIndex(ends.length, k => ends[k]! >= from); i < this.notes.length; i++) {
      const n = this.notes[i]!;
      if (n.time > to) break;
      if (endOf(n) >= from) out.push(n);
    }
    return out;
  }

  lastEnd(): number | null {
    return this.ends().at(-1) ?? null;
  }
}

/** All notes of a chart with fast lookups by time and column. */
export class NoteIndex {
  private readonly all = new Lane();
  private readonly cols = new Map<number, Lane>();
  private readonly byId = new Map<number, Note>();
  /** how many notes stand on a line of the file */
  private readonly lines = new Map<number, number>();

  constructor(notes: readonly Note[]) {
    const perCol = new Map<number, Note[]>();
    for (const n of notes) {
      if (this.byId.has(n.id)) throw new Error(`duplicate note id ${n.id}`);
      this.byId.set(n.id, n);
      this.count(n, 1);
      const list = perCol.get(n.col);
      if (list) list.push(n);
      else perCol.set(n.col, [n]);
    }
    this.all.load([...notes]);
    for (const [col, list] of perCol) this.lane(col).load(list);
  }

  private lane(col: number): Lane {
    let lane = this.cols.get(col);
    if (!lane) this.cols.set(col, (lane = new Lane()));
    return lane;
  }

  private count({ line }: Note, by: number): void {
    if (line !== null) this.lines.set(line, (this.lines.get(line) ?? 0) + by);
  }
  hasLine(line: number): boolean {
    return !!this.lines.get(line);
  }

  get size(): number {
    return this.byId.size;
  }

  /** Sorted by time, then column. Do not change it. */
  get sorted(): readonly Note[] {
    return this.all.notes;
  }

  get(id: number): Note | undefined {
    return this.byId.get(id);
  }

  add(note: Note): void {
    if (this.byId.has(note.id)) throw new Error(`duplicate note id ${note.id}`);
    this.byId.set(note.id, note);
    this.count(note, 1);
    this.all.add(note);
    this.lane(note.col).add(note);
  }

  remove(id: number): void {
    const note = this.byId.get(id);
    if (!note) return;
    this.byId.delete(id);
    this.count(note, -1);
    this.all.remove(note);
    this.lane(note.col).remove(note);
  }

  /** End of the last note: what the scroll model depends on. */
  lastTime(): number | null {
    return this.all.lastEnd();
  }

  /** Notes to draw for a range of times, long notes that only pass through included. */
  visible(from: number, to: number): Note[] {
    return this.all.touching(from, to);
  }

  /** Notes of a column whose head is in a tap row (`to` exclusive), on the grid or not. */
  headsIn(col: number, row: { from: number; to: number }): Note[] {
    const lane = this.lane(col);
    return lane.notes.slice(lane.firstFrom(row.from), lane.firstFrom(row.to));
  }

  /** Notes of a column with any part in from..to: what a new note there would run into. */
  inColumn(col: number, from: number, to: number): Note[] {
    return this.lane(col).touching(from, to);
  }

  /** The next head in a column after a time: the limit for a long note being drawn. */
  nextHead(col: number, after: number): Note | null {
    const lane = this.lane(col);
    return lane.notes[firstIndex(lane.notes.length, i => lane.notes[i]!.time > after)] ?? null;
  }

  /** Different head times with from <= time < to, for tick sounds. A chord is one time. */
  headTimes(from: number, to: number): number[] {
    const out: number[] = [];
    for (let i = this.all.firstFrom(from); i < this.all.notes.length; i++) {
      const t = this.all.notes[i]!.time;
      if (t >= to) break;
      if (t !== out.at(-1)) out.push(t);
    }
    return out;
  }
}
