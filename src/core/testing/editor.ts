/** Test helper: the plainest possible editor, to try writeOsu with. The app edits with ChartDoc (core/time/history.ts). */
import { OSU } from '../numbers';
import type { Chart, Note } from '../types';
import type { OsuDoc } from '../osu/parse';
import { byTime, sameNote } from '../osu/render';
import { isUntouched, OsuWriteError, writeOsu } from '../osu/write';

export interface NewNote {
  col: number;
  time: number;
  end?: number | null;
}

export interface NoteChange {
  id: number;
  col?: number;
  time?: number;
  /** left out: a long note keeps its length; null: it becomes a normal note */
  end?: number | null;
}

export interface NoteEdit {
  add?: readonly NewNote[];
  remove?: readonly number[];
  change?: readonly NoteChange[];
}

interface Step {
  before: Note[];
  after: Note[];
}

export class ChartEditor {
  readonly doc: OsuDoc;
  #chart: Chart;
  #byId: Map<number, Note>;
  #undo: Step[] = [];
  #redo: Step[] = [];
  #nextId: number;

  constructor(doc: OsuDoc) {
    this.doc = doc;
    this.#chart = doc.chart;
    this.#byId = new Map(doc.chart.notes.map((n) => [n.id, n]));
    this.#nextId = doc.chart.notes.length + 1;
  }

  /** A new object after every change; old ones stay valid. `notes` is sorted by time. */
  get chart(): Chart {
    return this.#chart;
  }

  get canEdit(): boolean {
    return this.doc.readOnly.length === 0;
  }

  get canUndo(): boolean {
    return this.#undo.length > 0;
  }

  get canRedo(): boolean {
    return this.#redo.length > 0;
  }

  /** False again after undoing everything. */
  get isChanged(): boolean {
    return !isUntouched(this.doc, this.#chart.notes);
  }

  note(id: number): Note | undefined {
    return this.#byId.get(id);
  }

  /**
   * One call is one undo step. All or nothing: a bad value throws a RangeError and changes nothing.
   * Notes on top of each other are allowed here; the screen decides what a tap or a paste means.
   * Returns the added notes, in the order they were given.
   */
  apply(edit: NoteEdit): Note[] {
    if (!this.canEdit) throw new OsuWriteError('read-only');
    const step: Step = { before: [], after: [] };
    const touched = new Set<number>();
    const take = (id: number): Note => {
      const note = this.#byId.get(id);
      if (!note || touched.has(id)) throw new RangeError(`note ${id}: ${note ? 'edited twice' : 'unknown'}`);
      touched.add(id);
      return note;
    };
    for (const id of edit.remove ?? []) step.before.push(take(id));
    for (const change of edit.change ?? []) {
      const before = take(change.id);
      const time = change.time ?? before.time;
      const end = change.end !== undefined ? change.end : before.end === null ? null : before.end + time - before.time;
      const after: Note = { ...before, col: change.col ?? before.col, time, end };
      this.#check(after, before.end === before.time);
      if (sameNote(before, after)) continue;
      step.before.push(before);
      step.after.push(after);
    }
    let id = this.#nextId;
    const added = (edit.add ?? []).map(({ col, time, end = null }): Note => {
      const note: Note = { id: id++, col, time, end, line: null };
      this.#check(note, false);
      return note;
    });
    step.after.push(...added);
    if (step.before.length === 0 && step.after.length === 0) return added;

    this.#nextId = id;
    this.#swap(step.before, step.after);
    this.#undo.push(step);
    this.#redo = [];
    return added;
  }

  undo(): boolean {
    const step = this.#undo.pop();
    if (!step) return false;
    this.#swap(step.after, step.before);
    this.#redo.push(step);
    return true;
  }

  redo(): boolean {
    const step = this.#redo.pop();
    if (!step) return false;
    this.#swap(step.before, step.after);
    this.#undo.push(step);
    return true;
  }

  /** The .osu as it is now; the original bytes when nothing differs from the file. */
  bytes(): Uint8Array {
    return writeOsu(this.doc, this.#chart.notes);
  }

  #swap(out: readonly Note[], into: readonly Note[]): void {
    for (const note of out) this.#byId.delete(note.id);
    for (const note of into) this.#byId.set(note.id, note);
    const gone = new Set(out.map((n) => n.id));
    const notes = this.#chart.notes.filter((n) => !gone.has(n.id));
    notes.push(...into);
    notes.sort(byTime);
    this.#chart = { ...this.#chart, notes };
  }

  #check(note: Note, emptyHoldAllowed: boolean): void {
    const { col, time, end } = note;
    const inRange = (value: number): boolean => Number.isInteger(value) && Math.abs(value) <= OSU.maxNumber;
    const ok =
      Number.isInteger(col) &&
      col >= 0 &&
      col < this.doc.chart.keys &&
      inRange(time) &&
      (end === null || (inRange(end) && (end > time || (emptyHoldAllowed && end === time))));
    if (!ok) throw new RangeError(`bad note: col ${col}, time ${time}, end ${end}`);
  }
}
