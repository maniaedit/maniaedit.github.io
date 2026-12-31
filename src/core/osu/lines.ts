/** The preserving layer: a file is bytes, and a line is a range of those bytes. */

export interface LineRange {
  start: number;
  /** end of the content, before the line ending */
  end: number;
  /** start of the following line */
  next: number;
}

export type Eol = '' | '\n' | '\r' | '\r\n';

const CR = 13;
const LF = 10;

/** Splits like a text reader does: CRLF, LF and a lone CR all end a line. */
export function splitLines(bytes: Uint8Array, from: number): LineRange[] {
  const lines: LineRange[] = [];
  let start = from;
  for (let i = from; i < bytes.length; i++) {
    const b = bytes[i];
    if (b !== CR && b !== LF) continue;
    const next = b === CR && bytes[i + 1] === LF ? i + 2 : i + 1;
    lines.push({ start, end: i, next });
    start = next;
    i = next - 1;
  }
  if (start < bytes.length) lines.push({ start, end: bytes.length, next: bytes.length });
  return lines;
}

export function eolOf(bytes: Uint8Array, line: LineRange): Eol {
  if (line.next === line.end) return '';
  if (line.next - line.end === 2) return '\r\n';
  return bytes[line.end] === CR ? '\r' : '\n';
}

/** The most used line ending of the file; CRLF when there is none. */
export function mainEol(bytes: Uint8Array, lines: readonly LineRange[]): Eol {
  let crlf = 0;
  let lf = 0;
  let cr = 0;
  for (const line of lines) {
    const eol = eolOf(bytes, line);
    if (eol === '\r\n') crlf++;
    else if (eol === '\n') lf++;
    else if (eol === '\r') cr++;
  }
  if (lf > crlf && lf >= cr) return '\n';
  if (cr > crlf) return '\r';
  return '\r\n';
}

export function sameBytes(a: Uint8Array, b: Uint8Array): boolean {
  if (a === b) return true;
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false;
  return true;
}

export function concatBytes(parts: readonly Uint8Array[]): Uint8Array {
  let length = 0;
  for (const part of parts) length += part.length;
  const out = new Uint8Array(length);
  let at = 0;
  for (const part of parts) {
    out.set(part, at);
    at += part.length;
  }
  return out;
}

const encoder = new TextEncoder();
export const encodeText = (text: string): Uint8Array => encoder.encode(text);

// ignoreBOM: a BOM in the middle of a file is content and must not vanish.
const decoder = new TextDecoder('utf-8', { ignoreBOM: true });
/** Invalid bytes become U+FFFD here; the bytes themselves are never written back from text. */
export const decodeText = (bytes: Uint8Array): string => decoder.decode(bytes);
