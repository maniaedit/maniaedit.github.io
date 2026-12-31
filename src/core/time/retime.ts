import type { Note } from '../types';
import type { SnapGrid } from './grid';

/**
 * Where a time of the old grid lies on the new one, for a changed BPM or offset. Times on the grid are computed anew
 * from their tick number, times off the grid keep their place within the beat.
 */
export function retime(time: number, from: SnapGrid, to: SnapGrid): number {
  if (from.sections.length !== to.sections.length) throw new Error('the grids must have the same red lines');
  const tick = from.snapOf(time);
  if (tick) return to.tick(tick.section, tick.n, tick.div).time;
  const a = from.sectionAt(time);
  const b = to.sections[a.index]!;
  return Math.floor(b.time + ((time - a.time) / a.beatLength) * b.beatLength);
}

export function retimeNote(note: Note, from: SnapGrid, to: SnapGrid): Pick<Note, 'time' | 'end'> {
  return { time: retime(note.time, from, to), end: note.end === null ? null : retime(note.end, from, to) };
}
