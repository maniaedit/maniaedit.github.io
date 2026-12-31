import { describe, expect, it } from 'vitest';
import { packSpare, toDrop, unpackSpare } from './store';

describe('making room', () => {
  const k = (key: string, openedAt: number, edited: boolean) =>
    ({ format: 1, key, name: key, size: 1, openedAt, editedAt: edited ? openedAt : 0, added: 0, removed: 0, at: null, charts: edited ? [{ index: 0, bytes: new Uint8Array(1) }] : [] });
  const gone = (...old: ReturnType<typeof k>[]): string[] => toDrop(old, 4).map(o => o.key).sort();
  it('never drops a file with edits, however many there are', () => {
    const edited = Array.from({ length: 9 }, (_, i) => k(`e${i}`, i, true));
    expect(gone(...edited)).toEqual([]);
    expect(gone(...edited, k('a', 50, false), k('b', 1, false))).toEqual(['a', 'b']);
  });
  it('drops the oldest of the others', () => {
    expect(gone(k('a', 3, false), k('b', 1, false), k('c', 2, false))).toEqual([]);
    expect(gone(k('a', 3, false), k('b', 1, false), k('c', 2, false), k('d', 4, false))).toEqual(['b']);
    expect(gone(k('a', 3, false), k('b', 1, false), k('old', 0, true), k('older', -1, true))).toEqual(['b']);
  });
});

describe('spare copy', () => {
  const kept = { format: 1, key: 'k', name: '이름.osz', size: 9, openedAt: 1, editedAt: 2, added: 3, removed: 0, at: { index: 1, time: 5 } };
  it('comes back byte for byte, whatever the bytes', () => {
    const bytes = Uint8Array.from({ length: 300_000 }, (_, i) => (i * 7919) >> 3);
    const k = { ...kept, charts: [{ index: 1, bytes, lines: [12, null, 7] }, { index: 4, bytes: new Uint8Array() }] };
    expect(unpackSpare(packSpare(k))).toEqual(k);
  });
  it('is nothing when there is none or it is damaged', () => {
    expect(unpackSpare(null)).toBeNull();
    expect(unpackSpare('{"key":')).toBeNull();
    expect(unpackSpare('{}')).toBeNull();
  });
});
