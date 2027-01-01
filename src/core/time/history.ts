import { GRID, HISTORY } from '../numbers';
import type { Chart, Note, TimingPoint } from '../types';
import { NoteIndex } from './notes';

/** What happened to one note; null = it did not exist. */
interface NoteChange {
  id: number;
  before: Note | null;
  after: Note | null;
}

interface Lanes {
  keys: number;
  /** see ChartDoc.beyond */
  beyond: readonly Note[];
}

interface Step {
  notes: NoteChange[];
  points: { before: readonly TimingPoint[]; after: readonly TimingPoint[] } | null;
  lanes: { before: Lanes; after: Lanes } | null;
}

/** What an undo, redo or finished gesture changed, for redrawing and for showing the place. */
export interface Changed {
  added: Note[];
  removed: Note[];
  points: boolean;
  keys: boolean;
}

/** `line`: only when it takes the place of a note of the file, see ChartDoc.goneNote(). */
export type NewNote = Omit<Note, 'id' | 'line'> & { line?: number | null };

const same = (a: Note | null, b: Note | null) =>
  a === b || (!!a && !!b && a.col === b.col && a.time === b.time && a.end === b.end && a.line === b.line);

function summary({ notes, points, lanes }: Step, forward: boolean): Changed {
  const list = (key: 'before' | 'after') => notes.map(c => c[key]).filter(n => n !== null);
  return { added: list(forward ? 'after' : 'before'), removed: list(forward ? 'before' : 'after'), points: points !== null, keys: lanes !== null };
}

/**
 * One gesture of one finger. Its edits show at once; `commit` makes them one undo step, `cancel` takes them back.
 * Two gestures may be open together (two thumbs). A note one of them has touched cannot be touched by the other:
 * the edit is then refused.
 */
export class Gesture {
  private readonly changes = new Map<number, NoteChange>();
  private points: Step['points'] = null;
  private lanes: Step['lanes'] = null;
  private open = true;

  /** @internal */
  constructor(private readonly doc: ChartDoc) {}

  /** @internal */
  holds(id: number): boolean {
    return this.changes.has(id);
  }

  /** Throws where there is no such lane: nobody could see or touch the note, and no file can hold it. */
  add(note: NewNote): Note {
    if (!this.doc.hasLane(note.col)) throw new RangeError(`lane ${note.col} of ${this.doc.keys}`);
    const full: Note = { ...note, id: this.doc.newId(), line: note.line ?? null };
    this.set(full.id, full);
    return full;
  }

  /** False when there is no such note, or another finger has it. */
  remove(id: number): boolean {
    return this.doc.notes.get(id) !== undefined && this.set(id, null);
  }

  /** Moves or resizes a note; it stays the same note, on the same line of the file. False as for remove(), and without a lane. */
  replace(id: number, change: Partial<Omit<NewNote, 'line'>>): boolean {
    const note = this.doc.notes.get(id);
    return note !== undefined && this.doc.hasLane(change.col ?? note.col) && this.set(id, { ...note, ...change });
  }

  /** New timing (only for charts made in the app), together with the notes moved in the same gesture. */
  setPoints(points: readonly TimingPoint[]): void {
    this.assertOpen();
    this.points = { before: this.points?.before ?? this.doc.points, after: points };
    this.doc.apply([], points, null);
  }

  /** Another key count. Notes without a lane go behind `beyond`; those that were there and have one again come back. */
  setKeys(keys: number): void {
    this.assertOpen();
    const { notes, beyond, keys: old } = this.doc;
    const gone = notes.sorted.filter(n => n.col >= keys);
    for (const n of gone) if (!this.set(n.id, null)) throw new Error('note is held');
    const after = { keys, beyond: [...beyond.filter(n => n.col >= keys), ...gone] };
    this.lanes = { before: this.lanes?.before ?? { keys: old, beyond }, after };
    this.doc.apply([], null, after);
    const lines = new Set(notes.sorted.map(n => n.line));
    for (const n of beyond) if (n.col < keys) this.set(n.id, lines.has(n.line) ? { ...n, line: null } : n);
  }

  private set(id: number, after: Note | null): boolean {
    this.assertOpen();
    if (this.doc.heldByOther(id, this)) return false;
    const now = this.doc.notes.get(id) ?? null;
    const change = this.changes.get(id);
    if (change) change.after = after;
    else this.changes.set(id, { id, before: now, after });
    this.doc.apply([{ id, before: now, after }], null, null);
    return true;
  }

  /** Ends the gesture. Null when it changed nothing in the end: then there is no undo step. */
  commit(): Changed | null {
    this.assertOpen();
    this.open = false;
    const notes = [...this.changes.values()].filter(c => !same(c.before, c.after));
    const points = this.points && this.points.before !== this.points.after ? this.points : null;
    const lanes = this.lanes && this.lanes.before.keys !== this.lanes.after.keys ? this.lanes : null;
    const step = notes.length || points || lanes ? { notes, points, lanes } : null;
    this.doc.finish(this, step);
    return step && summary(step, true);
  }

  /** Takes back everything this gesture did. */
  cancel(): void {
    this.assertOpen();
    this.open = false;
    this.doc.apply([...this.changes.values()].map(c => ({ id: c.id, before: c.after, after: c.before })), this.points?.before ?? null, this.lanes?.before ?? null);
    this.doc.finish(this, null);
  }

  private assertOpen(): void {
    if (!this.open) throw new Error('gesture already ended');
  }
}

/** The notes, timing and key count being edited, with undo and redo. */
export class ChartDoc {
  readonly notes: NoteIndex;
  private currentPoints: readonly TimingPoint[];
  private lanes: Lanes;
  private readonly undoSteps: Step[] = [];
  private readonly redoSteps: Step[] = [];
  private readonly gestures = new Set<Gesture>();
  private nextId: number;
  /** the notes of the file, for lookups */
  private file: NoteIndex | null = null;
  private edits = 0;

  constructor(
    chart: Pick<Chart, 'keys' | 'notes' | 'points'>,
    private readonly maxSteps: number = HISTORY.maxSteps,
    /** the notes of the file, where they are not the ones to start with */
    private readonly fileNotes: readonly Note[] = chart.notes,
    /** `beyond` from last time */
    beyond: readonly Omit<Note, 'id'>[] = [],
  ) {
    this.notes = new NoteIndex(chart.notes);
    this.currentPoints = chart.points;
    this.nextId = chart.notes.reduce((m, n) => Math.max(m, n.id), -1) + 1;
    this.lanes = { keys: chart.keys, beyond: beyond.filter(n => n.col >= chart.keys).map(n => ({ ...n, id: this.newId() })) };
  }

  get points(): readonly TimingPoint[] {
    return this.currentPoints;
  }

  get keys(): number {
    return this.lanes.keys;
  }

  /** The notes that key changes took away and whose lanes have not come back: with its lane each of them returns. */
  get beyond(): readonly Note[] {
    return this.lanes.beyond;
  }

  hasLane(col: number): boolean {
    return col >= 0 && col < this.keys;
  }

  /**
   * The note of the file that stood in this place (to a ms: other programs round differently) and is gone now. A note
   * put back there takes its line, and with it the hitsound; also as a long note or with another length.
   */
  goneNote(col: number, time: number): Note | null {
    const off = (n: Note): number => Math.abs(n.time - time);
    const near = (this.file ??= new NoteIndex(this.fileNotes)).inColumn(col, time - GRID.onGridMs, time + GRID.onGridMs);
    const free = near.filter(n => n.line !== null && off(n) <= GRID.onGridMs && !this.notes.hasLine(n.line)).sort((a, b) => off(a) - off(b));
    return free[0] ?? null;
  }

  /** Goes up with every change of the content, undo and redo included: compare it to know what is saved. */
  get revision(): number {
    return this.edits;
  }

  get canUndo(): boolean {
    return this.undoSteps.length > 0;
  }

  get canRedo(): boolean {
    return this.redoSteps.length > 0;
  }

  begin(): Gesture {
    const g = new Gesture(this);
    this.gestures.add(g);
    return g;
  }

  /** Several edits as one step (flip, paste, delete a selection). An exception takes all of them back. */
  edit(change: (g: Gesture) => void): Changed | null {
    const g = this.begin();
    try {
      change(g);
    } catch (e) {
      g.cancel();
      throw e;
    }
    return g.commit();
  }

  /** How many notes have no lane with this key count. */
  notesBeyond(keys: number): number {
    return this.notes.sorted.reduce((sum, n) => sum + Number(n.col >= keys), 0);
  }

  /**
   * Another key count: every note keeps its lane, those without one go, and those that went before and have one again
   * return, all in one step. Straight back to a count of a moment ago is an undo.
   */
  setKeys(keys: number): Changed | null {
    if (this.gestures.size > 0 || keys === this.keys) return null;
    for (let i = this.undoSteps.length - 1; this.undoSteps[i]?.lanes; i--) {
      if (this.undoSteps[i]!.lanes!.before.keys !== keys) continue;
      let last: Changed | null = null;
      while (this.undoSteps.length > i) last = this.undo();
      return last;
    }
    return this.edit(g => g.setKeys(keys));
  }

  /** Null when there is nothing to undo, or a finger is in the middle of a gesture. */
  undo(): Changed | null {
    return this.travel(this.undoSteps, this.redoSteps, false);
  }

  redo(): Changed | null {
    return this.travel(this.redoSteps, this.undoSteps, true);
  }

  private travel(from: Step[], to: Step[], forward: boolean): Changed | null {
    if (this.gestures.size > 0) return null;
    const step = from.pop();
    if (!step) return null;
    const { notes, points, lanes } = step;
    if (forward) this.apply(notes, points?.after ?? null, lanes?.after ?? null);
    else this.apply(notes.map(c => ({ id: c.id, before: c.after, after: c.before })), points?.before ?? null, lanes?.before ?? null);
    to.push(step);
    return summary(step, forward);
  }

  /** @internal */
  apply(changes: readonly NoteChange[], points: readonly TimingPoint[] | null, lanes: Lanes | null): void {
    for (const c of changes) {
      this.notes.remove(c.id);
      if (c.after) this.notes.add(c.after);
    }
    if (points) this.currentPoints = points;
    if (lanes) this.lanes = lanes;
    if (changes.length > 0 || points || lanes) this.edits++;
  }

  /** @internal */
  finish(g: Gesture, step: Step | null): void {
    this.gestures.delete(g);
    if (!step) return;
    this.undoSteps.push(step);
    if (this.undoSteps.length > this.maxSteps) this.undoSteps.shift();
    this.redoSteps.length = 0;
  }

  /** @internal */
  newId(): number {
    return this.nextId++;
  }

  /** @internal */
  heldByOther(id: number, g: Gesture): boolean {
    for (const other of this.gestures) if (other !== g && other.holds(id)) return true;
    return false;
  }
}
