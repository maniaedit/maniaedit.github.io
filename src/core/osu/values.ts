/** Number reading with the same strictness as the reader of lazer: null means "this line is dropped". */
import { OSU } from '../numbers';

// .NET skips only these spaces around a number, and allows NULs after it.
const AROUND = (number: string): RegExp => new RegExp(`^[\\t-\\r ]*(${number})[\\t-\\r ]*\\0*$`, 'i');
const DECIMAL = AROUND('[+-]?(?:\\d+\\.?\\d*|\\.\\d+)(?:e[+-]?\\d+)?');
const INTEGER = AROUND('[+-]?\\d+');
const NOT_A_NUMBER = AROUND('[+-]?nan');

// The spaces .NET trims from a line: U+0085 is one, U+FEFF is not.
const SPACE = '[\\t-\\r \\u0085\\u00a0\\u1680\\u2000-\\u200a\\u2028\\u2029\\u202f\\u205f\\u3000]';
const HEAD = new RegExp(`^${SPACE}+`);
const TAIL = new RegExp(`${SPACE}+$`);
export const trimStart = (text: string): string => text.replace(HEAD, '');
export const trimEnd = (text: string): string => text.replace(TAIL, '');
export const trim = (text: string): string => trimEnd(trimStart(text));

export function readDecimal(text: string | undefined, limit: number = OSU.maxNumber): number | null {
  const match = DECIMAL.exec(text ?? '');
  if (!match) return null;
  const value = Number(match[1]) + 0;
  return Math.abs(value) <= limit ? value : null;
}

/** A number lazer keeps with 32 bits: x, y and the values of [Difficulty]. */
export function readFloat(text: string | undefined, limit: number = OSU.maxNumber): number | null {
  const value = readDecimal(text, Infinity);
  if (value === null) return null;
  const float = Math.fround(value);
  return Math.abs(float) <= Math.fround(limit) ? float : null;
}

export function readInteger(text: string | undefined): number | null {
  const match = INTEGER.exec(text ?? '');
  if (!match) return null;
  const value = Number(match[1]) + 0;
  return Math.abs(value) <= OSU.maxNumber ? value : null;
}

/** Beat length may be NaN on a green line. */
export function readBeatLength(text: string | undefined): number | null {
  return NOT_A_NUMBER.test(text ?? '') ? NaN : readDecimal(text);
}

/** Key counts are rounded half to even. */
export function roundHalfEven(value: number): number {
  const floor = Math.floor(value);
  const rest = value - floor;
  if (rest !== 0.5) return Math.round(value);
  return floor % 2 === 0 ? floor : floor + 1;
}

/** In 32 bits like lazer, which decides for an x with fractions on the edge of a column. */
export function columnOfX(x: number, keys: number): number {
  const width = Math.fround(OSU.playfieldWidth / keys);
  return Math.min(Math.max(Math.floor(Math.fround(Math.fround(x) / width)), 0), keys - 1);
}

export function xOfColumn(col: number, keys: number): number {
  return Math.floor(((col + 0.5) * OSU.playfieldWidth) / keys);
}
