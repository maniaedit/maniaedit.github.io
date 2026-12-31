import type { Note } from '../types';
import { concatBytes, encodeText, eolOf, mainEol, sameBytes } from './lines';
import { type OsuDoc, parseOsu } from './parse';
import { renderNotes, sameNote } from './render';

export type OsuWriteErrorCode =
  /** the difficulty is view-only */
  | 'read-only'
  /** the written file did not read back as the same chart */
  | 'verify'
  /** a metadata value or key that cannot be one line, or a missing section */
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

/**
 * The file with these notes (`ChartDoc.notes.sorted`). A note keeps its `line` for as long as it is the
 * same note; new ones and copies have `line: null`. Timing points are not written: changes to them
 * would be lost, and imported timing is read-only. Untouched notes give back the original bytes. Anything else is read
 * back before it is returned, and an unexpected difference throws instead of being written.
 */
export function writeOsu(doc: OsuDoc, notes: readonly Note[]): Uint8Array {
  if (isUntouched(doc, notes)) return doc.original;
  if (doc.readOnly.length > 0) throw new OsuWriteError('read-only');
  const bytes = renderNotes(doc, notes);
  verify(doc, notes, bytes);
  return bytes;
}

function verify(doc: OsuDoc, notes: readonly Note[], bytes: Uint8Array): void {
  const written = parseOsu(bytes);
  const fail = (what: string): never => {
    throw new OsuWriteError('verify', `written file differs: ${what}`);
  };
  if (written.readOnly.length > 0) fail(written.readOnly.join());
  const place = (a: Note, b: Note): number =>
    a.time - b.time || a.col - b.col || (a.end ?? a.time) - (b.end ?? b.time) || Number(a.end !== null) - Number(b.end !== null);
  const wanted = [...notes].sort(place);
  const got = [...written.chart.notes].sort(place);
  if (wanted.length !== got.length || !wanted.every((note, i) => sameNote(note, got[i]!))) fail('notes');

  // Every line that is not a note must still be there, in the same order, byte for byte.
  const before = otherLines(doc);
  const after = otherLines(written);
  if (doc.objectsHeader === null) after.pop();
  if (before.length !== after.length || !before.every((line, i) => sameBytes(line, after[i]!))) fail('other lines');
}

function otherLines(doc: OsuDoc): Uint8Array[] {
  const noteLines = new Set(doc.chart.notes.map((n) => n.line));
  return doc.lines.filter((_, i) => !noteLines.has(i)).map((l) => doc.source.subarray(l.start, l.end));
}

export type FieldSection = 'General' | 'Editor' | 'Metadata' | 'Difficulty';

export interface FieldChange {
  section: FieldSection;
  key: string;
  value: string;
}

/**
 * Changes `Key: value` lines, only ever because the mapper asked for it (nothing else in the core
 * touches metadata or IDs). A missing key is added at the end of its section.
 */
export function setFields(bytes: Uint8Array, changes: readonly FieldChange[]): Uint8Array {
  return changes.reduce(setField, bytes);
}

function setField(bytes: Uint8Array, { section, key, value }: FieldChange): Uint8Array {
  if (/[\r\n]/.test(value) || !/^\w+$/.test(key)) throw new OsuWriteError('bad-field', key);
  const doc = parseOsu(bytes);
  if (doc.readOnly.includes('encoding')) throw new OsuWriteError('read-only');
  const eol = mainEol(doc.source, doc.lines);
  let inside = false;
  let last = -1;
  let found = -1;
  let colon = 0;
  doc.lines.forEach((line, i) => {
    const text = latin1(doc.source.subarray(line.start, line.end));
    if (/^\[.*\]\s*$/.test(text)) inside = text.trimEnd() === `[${section}]`;
    if (!inside || text.trim() === '') return;
    last = i;
    const at = text.indexOf(':');
    // The last one of a doubled key is the one that counts.
    if (at >= 0 && !/^\s*\/\//.test(text) && text.slice(0, at).trim() === key) {
      found = i;
      colon = at + 1;
      while (text[colon] === ' ') colon++;
    }
  });
  if (last < 0) throw new OsuWriteError('bad-field', `[${section}]`);
  const line = doc.lines[found >= 0 ? found : last]!;
  if (found >= 0) {
    const head = doc.source.subarray(0, line.start + colon);
    return concatBytes([head, encodeText(value), doc.source.subarray(line.end)]);
  }
  const ending = eolOf(doc.source, line);
  const space = section === 'General' || section === 'Editor' ? ' ' : '';
  return concatBytes([
    doc.source.subarray(0, line.next),
    encodeText(ending ? '' : eol),
    encodeText(`${key}:${space}${value}${ending}`),
    doc.source.subarray(line.next),
  ]);
}

/** One character per byte, so that positions in the text are positions in the bytes. */
function latin1(bytes: Uint8Array): string {
  let text = '';
  for (const byte of bytes) text += String.fromCharCode(byte);
  return text;
}

