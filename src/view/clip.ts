/** Copied notes: taken out of some cells, put down elsewhere, mirrored. Places are counted in beats, so the tempo may differ. No DOM. */
import type { Note } from '../core/types';
import type { Changed, Place, Tick } from '../core/time';
import { GRID } from '../core/numbers';
import type { EditView } from './edit-view';

/** Cells from one lane and row to another, all of them included. */
export interface Cells {
  left: number;
  right: number;
  low: Tick;
  high: Tick;
}
export interface Clip {
  /** lanes */
  width: number;
  /** see beatsOf() */
  beats: number;
  /** beats from a row's line down to its edge: for the outline */
  half: number;
  /** lanes from the left one, beats from the first row */
  notes: readonly { lane: number; at: number; end: number | null }[];
}
/** Where a clip goes: the beat of its first row, and its left lane. */
export interface Spot {
  beat: number;
  lane: number;
}
export type Made = Pick<Note, 'col' | 'time' | 'end'>;
export interface Paste {
  add: Made[];
  /** not written: too near to what is there, or outside the song or the lanes. The very same note, there already, is in neither list */
  out: Made[];
}

/** From the edge of the first row to that of the last one, ms. */
export function spanOf(v: EditView, c: Cells): { from: number; to: number } {
  return { from: v.grid.rowOf(c.low).from, to: v.grid.rowOf(c.high).to };
}
/** The notes that begin in these cells. */
export function notesIn(v: EditView, c: Cells): Note[] {
  const span = spanOf(v, c);
  const lanes = Array.from({ length: c.right - c.left + 1 }, (_, i) => c.left + i);
  return lanes.flatMap(col => v.chart.notes.headsIn(col, span));
}
/** Beats from the first row to the one after the last. */
export const beatsOf = ({ grid }: EditView, { low, high }: Cells): number => Math.max(1 / high.div, grid.beatOf(grid.step(high, 1)) - grid.beatOf(low));

export function copy(v: EditView, c: Cells, notes: readonly Note[]): Clip {
  const { grid } = v;
  const first = grid.beatOf(c.low);
  return {
    width: c.right - c.left + 1,
    beats: beatsOf(v, c),
    half: 0.5 / c.low.div,
    notes: notes.map(n => ({ lane: n.col - c.left, at: grid.beatAt(n.time) - first, end: n.end === null ? null : grid.beatAt(n.end) - first })),
  };
}
export const mirrored = (clip: Clip): Clip => ({ ...clip, notes: clip.notes.map(n => ({ ...n, lane: clip.width - 1 - n.lane })) });
/** Does a mirror change anything? */
export function lopsided(notes: readonly { lane: number; at: number; end: number | null }[], width: number): boolean {
  const key = (lane: number, n: { at: number; end: number | null }): string => `${lane} ${n.at} ${n.end}`;
  const there = new Set(notes.map(n => key(n.lane, n)));
  return notes.some(n => !there.has(key(width - 1 - n.lane, n)));
}

/** What a note here runs into: it would overlap, or be nearer than one can be written by hand. */
function inTheWay(v: EditView, { col, time, end }: Made): ReturnType<EditView['between']> {
  const gap = v.gapAt(v.snap(time));
  return v.between(col, time - gap, Math.max(time, end ?? time) + gap);
}

/** What PASTE would do there. Nothing that is there goes or changes for it. */
export function planPaste(v: EditView, clip: Clip, spot: Spot): Paste {
  const { grid, chart } = v;
  const notes = clip.notes.map(n => {
    const head = grid.placeOf(spot.beat + n.at);
    return { n, col: spot.lane + n.lane, head, end: n.end === null ? null : grid.placeOf(spot.beat + n.end) };
  });
  // One place has one time for all lanes: that of a chord that is there, else of a note of the file that is put back.
  const own = new Map<number, number>();
  for (const { col, head, end } of notes) {
    const gone = chart.goneNote(col, head.time);
    if (!gone) continue;
    own.set(head.exact, gone.time);
    if (end && gone.end !== null && Math.abs(gone.end - end.time) <= GRID.onGridMs) own.set(end.exact, gone.end);
  }
  const times = new Map<number, number>();
  const timeOf = (p: Place): number => {
    let t = times.get(p.exact);
    if (t === undefined) times.set(p.exact, (t = v.chordAt(p.exact)[0] ?? own.get(p.exact) ?? p.time));
    return t;
  };
  /** the clip's own last note in each lane, and the beat it ends on */
  const before = new Map<number, Made & { to: number }>();
  /** Around a red line off the beat two rows may become one, and a long note may have no length left. As near as they were copied they may be. */
  const fits = ({ col, time, end }: Made, { at }: Clip['notes'][number]): boolean => {
    const last = before.get(col);
    if (end !== null && end <= time) return false;
    if (!last) return true;
    const apart = (at - last.to) * grid.sectionAt(time).beatLength - 1;
    return time - (last.end ?? last.time) >= Math.max(last.end === null ? 1 : 0, Math.min(v.gapAt(v.snap(time)), apart));
  };
  const plan: Paste = { add: [], out: [] };
  for (const { n, col, head, end } of notes) {
    const made = { col, time: timeOf(head), end: end && timeOf(end) };
    const inside = chart.hasLane(col) && head.exact >= v.from - 1e-6 && Math.max(head.exact, end?.exact ?? -Infinity) <= v.to + 1e-6;
    const way = inside && fits(made, n) ? inTheWay(v, made) : null;
    const same = way?.notes.some(o => o.time === made.time && o.end === made.end);
    if (!same && (!way || way.fixed || way.notes.length)) {
      plan.out.push(made);
      continue;
    }
    before.set(col, { ...made, to: n.end ?? n.at });
    if (!same) plan.add.push(made);
  }
  return plan;
}
/** One step. A note in the place of one of the file takes its line, and with it the hitsound, as when it is written by hand. */
export function paste({ chart }: EditView, { add }: Paste): Changed | null {
  return chart.edit(g => {
    for (const n of add) g.add({ ...n, line: chart.goneNote(n.col, n.time)?.line ?? null });
  });
}
/** Mirrors notes where they are, in one step. One that would be too near to what is there is left out: it goes. */
export function flip(v: EditView, c: Cells, notes: readonly Note[]): { change: Changed | null; out: Made[] } {
  const own = new Set(notes);
  const turned = notes
    .map(n => ({ id: n.id, from: n.col, made: { col: c.left + c.right - n.col, time: n.time, end: n.end } }))
    .filter(t => t.made.col !== t.from) // the middle lane stays as it is
    .map(t => {
      const way = inTheWay(v, t.made);
      return { ...t, free: !way.fixed && way.notes.every(o => own.has(o)) };
    });
  const change = v.chart.edit(g => {
    for (const { id, made, free } of turned) {
      if (free) g.replace(id, { col: made.col });
      else g.remove(id);
    }
  });
  return { change, out: turned.filter(t => !t.free).map(t => t.made) };
}
