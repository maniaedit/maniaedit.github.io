/** Puts a list of notes back into the lines of its file, touching only the lines that changed. */
import { OSU } from '../numbers';
import type { Note } from '../types';
import { concatBytes, encodeText, type Eol, eolOf, mainEol } from './lines';
import type { OsuDoc } from './parse';
import { xOfColumn } from './values';

const EOL_BYTES: Record<Eol, Uint8Array> = { '': new Uint8Array(0), '\n': Uint8Array.of(10), '\r': Uint8Array.of(13), '\r\n': Uint8Array.of(13, 10) };

export const sameNote = (a: Note, b: Note): boolean => a.col === b.col && a.time === b.time && a.end === b.end;

/** Sort order of notes everywhere: time, then place in the file (new ones last), then column. */
export function byTime(a: Note, b: Note): number {
  return a.time - b.time || lineOrder(a, b) || a.col - b.col || a.id - b.id;
}

function lineOrder(a: Note, b: Note): number {
  if (a.line === null) return b.line === null ? 0 : 1;
  return b.line === null ? -1 : a.line - b.line;
}

/**
 * Lines of unchanged notes are copied. A note that kept its time is rewritten in place. A note that
 * changed its time stays where it is when the order allows it, else its line moves. New notes go
 * after the last line that is not later than them.
 */
export function renderNotes(doc: OsuDoc, notes: readonly Note[]): Uint8Array {
  const { source, lines, chart } = doc;
  const kept = new Map<number, Note>();
  const loose: Note[] = [];
  const originals = new Map(chart.notes.map((n) => [n.line!, n]));
  for (const note of notes) {
    if (note.line === null) {
      loose.push(note);
      continue;
    }
    if (!originals.has(note.line) || kept.has(note.line)) throw new Error(`note ${note.id}: bad line ${note.line}`);
    kept.set(note.line, note);
  }

  /** null = the line is removed */
  const replaced = new Map<number, Uint8Array | null>();
  const fixed: OsuDoc['objects'] = [];
  for (const object of doc.objects) {
    const before = originals.get(object.line);
    if (!before) {
      fixed.push(object);
      continue;
    }
    const after = kept.get(object.line);
    if (!after) {
      replaced.set(object.line, null);
    } else if (after.time !== before.time) {
      replaced.set(object.line, null);
      loose.push(after);
    } else {
      fixed.push(object);
      if (!sameNote(before, after)) replaced.set(object.line, patchLine(doc, before, after));
    }
  }

  const inserted = new Map<number, Uint8Array[]>();
  let appendHeader = false;
  if (loose.length > 0) {
    loose.sort(byTime);
    // earliest[i] = smallest time from i on; it only grows, so the last line not later than t is found by halving
    const earliest = fixed.map((o) => o.time);
    for (let i = earliest.length - 2; i >= 0; i--) earliest[i] = Math.min(earliest[i]!, earliest[i + 1]!);
    appendHeader = doc.objectsHeader === null;
    const top = doc.objectsHeader ?? lines.length;
    let gap = -2;
    let anchor = top;
    for (const note of loose) {
      let low = 0;
      let high = earliest.length;
      while (low < high) {
        const mid = (low + high) >> 1;
        if (earliest[mid]! <= note.time) low = mid + 1;
        else high = mid;
      }
      if (low !== gap) {
        gap = low;
        anchor = low === 0 ? top : fixed[low - 1]!.line;
      }
      const bytes = note.line === null ? encodeText(newLine(note, chart.keys)) : patchLine(doc, originals.get(note.line)!, note);
      const until = fixed[low]?.line ?? Infinity;
      if (note.line !== null && note.line > anchor && note.line < until) {
        replaced.set(note.line, bytes);
        anchor = note.line;
      } else {
        const list = inserted.get(anchor);
        if (list) list.push(bytes);
        else inserted.set(anchor, [bytes]);
      }
    }
  }

  const main = mainEol(source, lines);
  const lastLine = lines.at(-1);
  const openEnd = lastLine !== undefined && lastLine.next === lastLine.end;
  const parts: Uint8Array[] = [];
  // Runs of untouched lines are copied as one piece.
  let from = 0;
  let to: number = doc.bodyStart;
  const flush = (): void => {
    if (to > from) parts.push(source.subarray(from, to));
    from = to;
  };
  /** ending of the line before */
  let before: Eol = main;
  /** ending still to be written: it depends on whether another line follows */
  let open: { inner: Eol; last: Eol } | null = null;
  const next = (): void => {
    if (!open) return;
    parts.push(EOL_BYTES[open.inner]);
    before = open.inner;
    open = null;
  };
  const put = (bytes: Uint8Array, eol: Eol | null): void => {
    next();
    flush();
    parts.push(bytes);
    open = eol === null ? { inner: before, last: openEnd ? '' : before } : { inner: eol || main, last: eol };
  };
  lines.forEach((line, i) => {
    const bytes = replaced.get(i);
    const eol = eolOf(source, line);
    if (bytes) put(bytes, eol);
    else if (bytes === undefined && eol === '') put(source.subarray(line.start, line.end), eol);
    else if (bytes === undefined) {
      next();
      if (to !== line.start) {
        flush();
        from = line.start;
      }
      to = line.next;
      before = eol;
    }
    for (const added of inserted.get(i) ?? []) put(added, null);
  });
  if (appendHeader) {
    put(encodeText('[HitObjects]'), null);
    for (const added of inserted.get(lines.length) ?? []) put(added, null);
  }
  flush();
  if (open) parts.push(EOL_BYTES[(open as { last: Eol }).last]);
  return concatBytes(parts);
}

function newLine(note: Note, keys: number): string {
  const start = `${xOfColumn(note.col, keys)},${OSU.noteY},${note.time}`;
  return note.end === null
    ? `${start},${OSU.typeBits.circle},0,0:0:0:0:`
    : `${start},${OSU.typeBits.hold},0,${note.end}:0:0:0:0:`;
}

const COMMA = 44;
const COLON = 58;
const SLASH = 47;
const EMPTY = new Uint8Array(0);

/** Changes only the fields that differ; everything else keeps its bytes, readable or not. */
function patchLine(doc: OsuDoc, before: Note, after: Note): Uint8Array {
  const range = doc.lines[before.line!]!;
  const all = doc.source.subarray(range.start, range.end);
  if (sameNote(before, after)) return all;

  // A trailing comment and spaces are not part of the last field.
  let length = all.length;
  for (let i = 1; i + 1 < all.length; i++) {
    if (all[i] === SLASH && all[i + 1] === SLASH) {
      length = i;
      break;
    }
  }
  while (length > 0 && all[length - 1]! <= 32) length--;
  const fields: Uint8Array[] = [];
  let start = 0;
  for (let i = 0; i <= length; i++) {
    if (i < length && all[i] !== COMMA) continue;
    fields.push(all.subarray(start, i));
    start = i + 1;
  }

  if (after.col !== before.col) fields[0] = encodeText(String(xOfColumn(after.col, doc.chart.keys)));
  if (after.time !== before.time) fields[2] = encodeText(String(after.time));
  // An end earlier than its start reads as the start, so it is written again when the start moves.
  if (after.end !== before.end || (after.end !== null && after.time !== before.time)) {
    const { circle, hold } = OSU.typeBits;
    const type = Number(new TextDecoder().decode(fields[3]));
    if (before.end === null) fields[3] = encodeText(String((type & ~circle) | hold));
    else if (after.end === null) fields[3] = encodeText(String((type & ~hold) | circle));

    const old = fields[5] ?? EMPTY;
    // The hit sample: the whole field of a note, what follows the end time in a long note.
    let sample = old;
    if (before.end !== null) {
      const colon = old.indexOf(COLON);
      sample = colon < 0 ? EMPTY : old.subarray(colon + 1);
    }
    if (after.end !== null) {
      fields[5] = concatBytes([encodeText(`${after.end}:`), sample.length > 0 ? sample : encodeText('0:0:0:0:')]);
    } else {
      fields[5] = sample.length > 0 ? sample : encodeText('0:0:0:0:');
    }
  }

  const parts: Uint8Array[] = [];
  fields.forEach((field, i) => {
    if (i > 0) parts.push(Uint8Array.of(COMMA));
    parts.push(field);
  });
  parts.push(all.subarray(length));
  return concatBytes(parts);
}
