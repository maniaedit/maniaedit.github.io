import type { Note } from '../types';
import { sameBytes } from './lines';
import { type OsuDoc, parseOsu } from './parse';
import { changedFields, type FieldChange, fieldKey, renderNotes, sameNote } from './render';
import { trim } from './values';

export type OsuWriteErrorCode =
  /** the difficulty is view-only */
  | 'read-only'
  /** the written file did not read back as the same chart */
  | 'verify'
  /** a value or key that cannot be one line */
  | 'bad-field';

export class OsuWriteError extends Error {
  constructor(
    readonly code: OsuWriteErrorCode,
    message: string = code,
  ) {
    super(message);
    this.name = 'OsuWriteError';
  }
}

/** True when these notes are exactly the ones the file came with. */
export function isUntouched(doc: OsuDoc, notes: readonly Note[]): boolean {
  if (notes.length !== doc.chart.notes.length) return false;
  const originals = new Map(doc.chart.notes.map((n) => [n.line, n]));
  return notes.every((note) => {
    const original = note.line === null ? undefined : originals.get(note.line);
    return original !== undefined && sameNote(original, note);
  });
}

export interface Edits {
  keys?: number;
  fields?: readonly FieldChange[];
}

/** Whether single fields can be changed in it: also in charts whose notes are view-only, and in other modes. */
export const canSetFields = (doc: OsuDoc): boolean => !doc.readOnly.some((r) => r === 'refused' || r === 'encoding' || r === 'rewrite');

/**
 * The file with these notes (`ChartDoc.notes.sorted`), key count and fields. A note keeps its `line` for as long as it
 * is the same note; new ones and copies have `line: null`. Timing points are not written: changes to them would be lost,
 * and imported timing is read-only. Without any change the original bytes come back. Anything else is read back before
 * it is returned, and an unexpected difference throws instead of being written.
 */
export function writeOsu(doc: OsuDoc, notes: readonly Note[], { keys = doc.chart.keys, fields = [] }: Edits = {}): Uint8Array {
  const changed = changedFields(doc, keys, fields);
  const sameNotes = keys === doc.chart.keys && isUntouched(doc, notes);
  if (sameNotes && changed.length === 0) return doc.original;
  if (sameNotes ? !canSetFields(doc) : doc.readOnly.length > 0) throw new OsuWriteError('read-only');
  for (const { key, value } of changed) if (/[\r\n]/.test(value) || !/^\w+$/.test(key)) throw new OsuWriteError('bad-field', key);
  const bytes = renderNotes(doc, notes, keys, fields);
  verify(doc, notes, keys, changed, bytes);
  return bytes;
}

/** Changes `Key: value` lines of a file, see writeOsu. */
export function setFields(bytes: Uint8Array, fields: readonly FieldChange[]): Uint8Array {
  const doc = parseOsu(bytes);
  return writeOsu(doc, doc.chart.notes, { fields });
}

function verify(doc: OsuDoc, notes: readonly Note[], keys: number, fields: readonly FieldChange[], bytes: Uint8Array): void {
  const written = parseOsu(bytes);
  const fail = (what: string): never => {
    throw new OsuWriteError('verify', `written file differs: ${what}`);
  };
  if (written.readOnly.join() !== doc.readOnly.join()) fail(written.readOnly.join());
  if (written.chart.keys !== keys) fail('keys');
  for (const f of fields) if (written.fields.get(fieldKey(f))?.value !== trim(f.value)) fail(fieldKey(f));
  const place = (a: Note, b: Note): number =>
    a.time - b.time || a.col - b.col || (a.end ?? a.time) - (b.end ?? b.time) || Number(a.end !== null) - Number(b.end !== null);
  const wanted = [...notes].sort(place);
  const got = [...written.chart.notes].sort(place);
  if (wanted.length !== got.length || !wanted.every((note, i) => sameNote(note, got[i]!))) fail('notes');

  // Every other line must still be there, in the same order, byte for byte.
  const before = otherLines(doc, fields);
  const after = otherLines(written, fields, doc);
  if (before.length !== after.length || !before.every((line, i) => sameBytes(line, after[i]!))) fail('other lines');
}

/** Lines that are no note, none of these fields, and no header that `old` does not have. */
function otherLines(doc: OsuDoc, fields: readonly FieldChange[], old: OsuDoc = doc): Uint8Array[] {
  const own = new Set<number | null | undefined>(doc.chart.notes.map((n) => n.line));
  for (const f of fields) own.add(doc.fields.get(fieldKey(f))?.line);
  for (const s of doc.sections) if (!old.sections.some((o) => o.name === s.name)) own.add(s.line);
  return doc.lines.filter((_, i) => !own.has(i)).map((l) => doc.source.subarray(l.start, l.end));
}
