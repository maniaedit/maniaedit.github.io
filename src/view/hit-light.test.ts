import { describe, expect, it } from 'vitest';
import type { Note } from '../core/types';
import { NoteIndex } from '../core/time';
import { laneColor, litAt } from './hit-light';

const note = (id: number, col: number, time: number, end: number | null = null): Note => ({ id, col, time, end, line: null });
const notes = new NoteIndex([note(1, 0, 1000), note(2, 0, 1100), note(3, 1, 900, 1200), note(4, 2, 1105), note(5, 3, 990, 1050)]);
const at = (now: number, since = -Infinity): { head: number[]; tail: number[]; holding: number[] } => {
  const { head, tail, holding } = litAt(notes, 4, now, since, 170);
  return { head: [...head], tail: [...tail], holding: [...holding] };
};

describe('litAt', () => {
  it('knows the last note of each lane, what is held and what was let go', () => {
    expect(at(1100)).toEqual({ head: [1100, 900, -Infinity, 990], tail: [-Infinity, -Infinity, -Infinity, 1050], holding: [0, 1, 0, 0] });
  });
  it('at a faster rate a longer stretch of the song is still alight', () => {
    expect(litAt(notes, 4, 1260, -Infinity, 130).head[0]).toBe(-Infinity);
    expect(litAt(notes, 4, 1260, -Infinity, 260).head[0]).toBe(1100);
  });
  it('lights nothing that was over before playing began, but a long note that still sounds', () => {
    expect(at(1060, 1060)).toEqual({ head: [-Infinity, -Infinity, -Infinity, -Infinity], tail: [-Infinity, -Infinity, -Infinity, -Infinity], holding: [0, 1, 0, 0] });
    expect(at(1110, 1060).head).toEqual([1100, -Infinity, 1105, -Infinity]);
  });
});

describe('laneColor', () => {
  const [w, b, y] = ['#ffffff', '#37c9ff', '#ffd336'];
  const all = (lanes: number): string[] => Array.from({ length: lanes }, (_, l) => laneColor(l, lanes));
  it('alternates from the outside in, with the middle of an odd count apart', () => {
    expect(all(7)).toEqual([w, b, w, y, w, b, w]);
    expect(all(4)).toEqual([w, b, b, w]);
    expect(all(5)).toEqual([w, b, y, b, w]);
  });
});
