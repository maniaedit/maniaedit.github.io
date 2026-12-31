import { describe, expect, it } from 'vitest';
import { SAVE } from '../data/config';
import { keyFor, type Kept, packSpare, toDrop, unpackSpare, upgraded } from './store';

const nothing = { title: 'Name', artist: 'Someone', settings: [], info: {}, made: [], place: null };

describe('making room', () => {
  const k = (key: string, openedAt: number, edited: boolean) =>
    ({ ...nothing, format: SAVE.format, key, name: key, size: 1, openedAt, editedAt: edited ? openedAt : 0, added: 0, removed: 0, at: null, charts: edited ? [{ index: 0, bytes: new Uint8Array(1) }] : [] });
  const gone = (...old: ReturnType<typeof k>[]): string[] => toDrop(old, 4).map(o => o.key).sort();
  it('never drops a file with edits, however many there are', () => {
    const edited = Array.from({ length: 9 }, (_, i) => k(`e${i}`, i, true));
    expect(gone(...edited)).toEqual([]);
    expect(gone(...edited, k('a', 50, false), k('b', 1, false))).toEqual(['a', 'b']);
  });
  it('settings and new difficulties are edits too', () => {
    const plain = k('a', 1, false);
    for (const edits of [{ settings: [{ index: 0, hp: 8 }] }, { info: { tags: '' } }, { made: [{ index: SAVE.madeFrom, bytes: new Uint8Array(1) }] }])
      expect(toDrop([{ ...plain, ...edits }], 1)).toEqual([]);
    expect(toDrop([plain], 1)).toEqual([plain]);
  });
  it('drops the oldest of the others', () => {
    expect(gone(k('a', 3, false), k('b', 1, false), k('c', 2, false))).toEqual([]);
    expect(gone(k('a', 3, false), k('b', 1, false), k('c', 2, false), k('d', 4, false))).toEqual(['b']);
    expect(gone(k('a', 3, false), k('b', 1, false), k('old', 0, true), k('older', -1, true))).toEqual(['b']);
  });
});

describe('two pages with the same record', () => {
  const k = (by: string | undefined, on: number | undefined, editedAt: number): Kept => ({ ...nothing, format: SAVE.format, key: 'k', name: 'k', size: 1, openedAt: 1, editedAt, added: 0, removed: 0, at: null, charts: [], ...(by && { by }), ...(on !== undefined && { on }) });
  it('the later one goes beside what the other wrote meanwhile, and stays there', () => {
    expect(keyFor(k('b', 10, 30), k('a', 10, 20))).toBe('k-b');
    expect(keyFor(k('b', 10, 50), k('a', 10, 40))).toBe('k-b');
  });
  it('else it is the same record: nothing there, its own writes, those it began with, and those of an earlier build', () => {
    expect(keyFor(k('b', 0, 30), undefined)).toBe('k');
    expect(keyFor(k('b', 10, 30), k('b', 10, 20))).toBe('k');
    expect(keyFor(k('b', 20, 30), k('a', 10, 20))).toBe('k');
    expect(keyFor(k('b', 20, 30), k(undefined, undefined, 20))).toBe('k');
    expect(keyFor(k(undefined, undefined, 30), k('a', 10, 20))).toBe('k');
  });
  it('a spare copy that the stored one was made from is no other version', () => {
    expect(keyFor(k('b', 10, 30), k('a', 30, 40))).toBe('k');
  });
});

describe('spare copy', () => {
  const kept = { ...nothing, format: SAVE.format, key: 'k', name: '이름.osz', size: 9, openedAt: 1, editedAt: 2, added: 3, removed: 0, at: { index: 1, time: 5 } };
  it('comes back byte for byte, whatever the bytes', () => {
    const bytes = Uint8Array.from({ length: 300_000 }, (_, i) => (i * 7919) >> 3);
    const k = { ...kept, charts: [{ index: 1, bytes, lines: [12, null, 7], beyond: [{ col: 6, time: 5, end: null, line: 9 }] }, { index: 4, bytes: new Uint8Array() }], made: [{ index: SAVE.madeFrom, bytes }], settings: [{ index: 1, name: '日本', od: 8.3 }], info: { title: '', preview: -1 } };
    expect(unpackSpare(packSpare(k))).toEqual(k);
  });
  it('of an earlier build is brought up to this one, of a later one left alone', () => {
    const { title: _t, artist: _a, ...two } = { ...kept, format: 2, info: { tags: 'x' }, charts: [{ index: 1, bytes: Uint8Array.of(1, 200), lines: [5] }] };
    const { settings: _, info: _i, made: _m, place: _p, ...one } = { ...two, format: 1 };
    const spare = (k: object): string => JSON.stringify({ ...k, charts: [{ index: 1, bytes: 'Acg=', lines: [5] }] });
    const now = { ...two, format: SAVE.format, title: '', artist: '' };
    expect(unpackSpare(spare(two))).toEqual(now);
    expect(upgraded(two as unknown as Kept)).toEqual(now);
    const first = { ...now, info: {}, place: one.at };
    expect(unpackSpare(spare(one))).toEqual(first);
    expect(upgraded(one as unknown as Kept)).toEqual(first);
    expect(upgraded({ ...now, format: SAVE.format + 1 })).toBeNull();
  });
  it('is nothing when there is none or it is damaged', () => {
    expect(unpackSpare(null)).toBeNull();
    expect(unpackSpare('{"key":')).toBeNull();
    expect(unpackSpare('{}')).toBeNull();
  });
});
