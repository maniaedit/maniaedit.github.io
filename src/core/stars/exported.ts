/** What lazer rates is the exported file, so the notes must be in the order of its lines, sliders and spinners among them. */
import type { OsuDoc } from '../osu';
import { byTime } from '../osu/render';
import type { Note } from '../types';
import type { RatedNote } from './rating';

/**
 * The objects lazer would read from `writeOsu(doc, notes)`, in its order. A note that kept its time kept its line; the
 * others stand behind everything of the same time. Null when lazer does not open it, or not as mania.
 */
export function exportedNotes(doc: OsuDoc, notes: readonly Note[]): RatedNote[] | null {
  if (doc.readOnly.includes('refused') || doc.readOnly.includes('not-mania')) return null;
  const before = new Map(doc.chart.notes.map((n) => [n.line, n.time]));
  const kept: (RatedNote & { line: number })[] = [];
  const loose: Note[] = [];
  for (const note of notes) {
    if (note.line !== null && before.get(note.line) === note.time) kept.push({ ...asRead(note), line: note.line });
    else loose.push(note);
  }
  for (const { kind, line, col, time, end } of doc.issues) {
    if (col === null || time === null) continue;
    kept.push({ ...(kind === 'spinner' ? asRead({ col, time, end }) : { col, time, end }), line });
  }
  return [...kept.sort((a, b) => a.line - b.line), ...loose.sort(byTime)];
}

/** lazer keeps how long a note is and not its end, which can change the last digit of an end between two ms. */
const asRead = ({ col, time, end }: RatedNote): RatedNote => ({ col, time, end: end === null ? null : time + (end - time) });
