import { describe, expect, it } from 'vitest';
import type { Note, TimingPoint } from '../types';
import { SnapGrid } from './grid';
import { ChartDoc } from './history';
import { NoteIndex } from './notes';
import { retimeNote } from './retime';

const note = (id: number, col: number, time: number, end: number | null = null): Note => ({ id, col, time, end, line: 100 + id });
const red = (time: number, beatLength: number): TimingPoint => ({ time, beatLength, meter: 4, uninherited: true, line: 0 });
const start = () => new ChartDoc({ keys: 7, points: [red(0, 400)], notes: [note(0, 0, 0), note(1, 3, 400, 800), note(2, 6, 400)] });
const state = (d: ChartDoc) => JSON.stringify([d.notes.sorted, d.points]);

describe('history', () => {
  it('one gesture is one step; undo and redo give back the very notes', () => {
    const d = start();
    const s0 = state(d);
    const g = d.begin();
    g.add({ col: 1, time: 100, end: null });
    g.add({ col: 2, time: 100, end: null });
    g.remove(0);
    const done = g.commit()!;
    expect([done.added.length, done.removed.map(n => n.id)]).toEqual([2, [0]]);
    const s1 = state(d);
    expect(d.undo()!.removed.length).toBe(2);
    expect(state(d)).toBe(s0); // note 0 is back with its line of the file
    expect(d.canUndo).toBe(false);
    d.redo();
    expect(state(d)).toBe(s1);
    expect(d.redo()).toBeNull();
  });

  it('a long note drag is one step, and a gesture without effect is none', () => {
    const d = start();
    const g = d.begin();
    const ln = g.add({ col: 1, time: 0, end: null });
    for (const end of [100, 200, 300, 200]) g.replace(ln.id, { end });
    g.commit();
    expect(d.notes.get(ln.id)).toEqual({ id: ln.id, col: 1, time: 0, end: 200, line: null });
    d.undo();
    expect(d.notes.size).toBe(3);

    expect(d.edit(e => e.remove(e.add({ col: 5, time: 5, end: null }).id))).toBeNull();
    expect(d.edit(e => { e.replace(1, { end: 900 }); e.replace(1, { end: 800 }); })).toBeNull();
    expect(d.edit(e => e.remove(999))).toBeNull();
    expect([d.canUndo, d.canRedo]).toEqual([false, true]); // redo is still there
  });

  it('another key count is one step: lanes stay, and what has none is gone until UNDO', () => {
    const d = start();
    const s0 = state(d);
    expect([4, 6, 7, 10].map(k => d.notesBeyond(k))).toEqual([1, 1, 0, 0]);
    expect(d.setKeys(7)).toBeNull();
    expect(d.setKeys(4)).toMatchObject({ keys: true, added: [], removed: [{ id: 2 }] });
    expect([d.keys, d.notes.sorted.map(n => n.col)]).toEqual([4, [0, 3]]);
    d.edit(g => g.add({ col: 1, time: 50, end: null }));
    d.undo();
    expect(d.undo()).toMatchObject({ keys: true, added: [{ id: 2 }], removed: [] });
    expect([d.keys, state(d), d.canUndo]).toEqual([7, s0, false]);
    d.redo();
    expect([d.keys, d.notes.size]).toEqual([4, 2]);
  });
  it('trying key counts and going back gives the notes back', () => {
    const d = start();
    const s0 = state(d);
    for (const k of [4, 5, 10]) d.setKeys(k);
    const before = d.revision;
    expect(d.setKeys(7)!.keys).toBe(true);
    expect([d.keys, state(d), d.canUndo]).toEqual([7, s0, false]);
    expect(d.revision).toBeGreaterThan(before);
  });
  it('over an edit of notes too: what went with its lane returns with it, in one step', () => {
    const d = start();
    d.setKeys(4);
    d.edit(g => g.remove(0));
    expect(d.beyond).toMatchObject([{ id: 2, line: 102 }]);
    const s1 = state(d);
    expect(d.setKeys(6)).toMatchObject({ added: [], removed: [] });
    expect(d.setKeys(7)).toMatchObject({ keys: true, added: [{ id: 2, col: 6, line: 102 }], removed: [] });
    expect([d.keys, d.notes.sorted.map(n => n.id), d.beyond]).toEqual([7, [1, 2], []]);
    d.undo();
    d.undo();
    expect([state(d), d.beyond.length]).toEqual([s1, 1]);
    d.undo();
    d.undo();
    expect([d.keys, d.notes.size, d.beyond.length]).toEqual([7, 3, 0]);
    // a note written in a new lane as well, and one taken from lane to lane keeps its line only while it is the only one
    d.setKeys(10);
    d.edit(g => g.add({ col: 9, time: 5, end: null }));
    d.setKeys(8);
    d.edit(g => g.add({ col: 0, time: 700, end: null }));
    d.setKeys(10);
    expect(d.notes.sorted.map(n => n.col)).toEqual([0, 9, 3, 6, 0]);
  });
  it('those from last time are still waiting', () => {
    const d = new ChartDoc({ keys: 4, points: [], notes: [note(0, 0, 0)] }, undefined, undefined, [{ col: 6, time: 400, end: null, line: 12 }, { col: 2, time: 1, end: null, line: null }]);
    d.setKeys(5);
    expect(d.notes.size).toBe(1);
    d.setKeys(8);
    expect(d.notes.sorted).toMatchObject([{ id: 0 }, { col: 6, time: 400, line: 12 }]);
    expect(new Set(d.notes.sorted.map(n => n.id)).size).toBe(2);
  });
  it('no note without a lane, by whatever way', () => {
    const d = start();
    const s0 = state(d);
    expect(() => d.edit(g => g.add({ col: 7, time: 0, end: null }))).toThrow(RangeError);
    expect(d.edit(g => expect([g.replace(0, { col: 7 }), g.replace(0, { col: -1 })]).toEqual([false, false]))).toBeNull();
    expect([state(d), d.canUndo]).toEqual([s0, false]);
  });
  it('no other key count while a finger is down, and none is kept when a gesture is taken back', () => {
    const d = start();
    const g = d.begin();
    expect(d.setKeys(5)).toBeNull();
    g.setKeys(9);
    expect(d.keys).toBe(9);
    g.cancel();
    expect([d.keys, d.canUndo]).toEqual([7, false]);
  });

  it('a new step drops redo', () => {
    const d = start();
    d.edit(g => g.remove(0));
    d.undo();
    d.edit(g => g.remove(1));
    expect(d.redo()).toBeNull();
  });

  it('cancel and exceptions take everything back', () => {
    const d = start();
    const s0 = state(d);
    const g = d.begin();
    g.add({ col: 1, time: 1, end: null });
    g.remove(1);
    g.setPoints([red(5, 300)]);
    g.cancel();
    expect(state(d)).toBe(s0);
    expect(() => d.edit(e => { e.remove(0); throw new Error('x'); })).toThrow('x');
    expect(state(d)).toBe(s0);
    expect(d.canUndo).toBe(false);
    expect(() => g.remove(0)).toThrow();
  });

  it('two thumbs at once: two steps, and they cannot touch the same note', () => {
    const d = start();
    const s0 = state(d);
    const left = d.begin();
    const ln = left.add({ col: 0, time: 1000, end: 1100 });
    const right = d.begin();
    expect(right.remove(ln.id)).toBe(false);
    right.add({ col: 6, time: 1000, end: null });
    right.commit();
    expect(d.undo()).toBeNull(); // a finger is still down
    left.replace(ln.id, { end: 1200 });
    left.commit();
    d.undo();
    expect(d.notes.sorted.map(n => n.col)).toEqual([0, 3, 6, 6]);
    d.undo();
    expect(state(d)).toBe(s0);
  });

  it('new BPM with all notes moved is one step', () => {
    const d = start();
    const s0 = state(d);
    d.edit(g => {
      const next = [red(10, 300)];
      const a = new SnapGrid(d.points);
      const b = new SnapGrid(next);
      for (const n of [...d.notes.sorted]) g.replace(n.id, retimeNote(n, a, b));
      g.setPoints(next);
    });
    // beats 0, 1-2, 1 -> 10, 310-610, 310
    expect(d.notes.sorted.map(n => [n.time, n.end])).toEqual([[10, null], [310, 610], [310, null]]);
    expect(d.points[0]!.beatLength).toBe(300);
    d.undo();
    expect(state(d)).toBe(s0);
  });

  it('random edits: undo to the start and redo to the end pass the same states', () => {
    const d = start();
    let seed = 3;
    const rnd = (n: number) => (seed = (seed * 48271) % 2147483647) % n;
    const states = [state(d)];
    while (states.length < 200) {
      const changed = d.edit(g => {
        for (let k = 0; k <= rnd(4); k++) {
          const some = d.notes.sorted[rnd(Math.max(1, d.notes.size))];
          const kind = rnd(3);
          if (kind === 0 || !some) g.add({ col: rnd(7), time: rnd(5000), end: null });
          else if (kind === 1) g.remove(some.id);
          else g.replace(some.id, { col: rnd(7), time: rnd(5000) });
        }
      });
      if (changed) states.push(state(d));
    }
    for (let i = states.length - 2; i >= 0; i--) { d.undo(); expect(state(d)).toBe(states[i]); }
    for (let i = 1; i < states.length; i++) { d.redo(); expect(state(d)).toBe(states[i]); }
  });

  it('keeps a limited number of steps, and counts revisions', () => {
    const d = new ChartDoc({ keys: 7, points: [], notes: [] }, 3);
    const r = d.revision;
    for (let i = 0; i < 5; i++) d.edit(g => g.add({ col: 0, time: i, end: null }));
    expect(d.revision).toBeGreaterThan(r);
    while (d.undo());
    expect(d.notes.sorted.map(n => n.time)).toEqual([0, 1]);
  });
});

describe('note index', () => {
  it('finds long notes that only pass through', () => {
    const x = new NoteIndex([note(0, 0, 0, 5000), note(1, 1, 100), note(2, 2, 3000, 3500), note(3, 3, 4000)]);
    const ids = (a: number, b: number) => x.visible(a, b).map(n => n.id);
    expect(ids(1000, 2000)).toEqual([0]);
    expect(ids(3500, 4000)).toEqual([0, 2, 3]);
    expect(ids(5001, 9000)).toEqual([]);
    x.remove(0);
    expect(ids(1000, 2000)).toEqual([]);
    expect(x.lastTime()).toBe(4000);
    x.add(note(9, 1, 200, 9000));
    expect(ids(5001, 6000)).toEqual([9]);
    expect(x.lastTime()).toBe(9000);
  });
  it('column lookups and head times', () => {
    const x = new NoteIndex([note(0, 0, 0), note(1, 1, 0), note(2, 0, 100, 300), note(3, 0, 400)]);
    expect(x.headTimes(0, 400)).toEqual([0, 100]);
    expect(x.nextHead(0, 100)?.id).toBe(3);
    expect(x.nextHead(1, 0)).toBeNull();
    expect(x.inColumn(0, 200, 250).map(n => n.id)).toEqual([2]);
    expect(x.headsIn(0, { from: 0, to: 100 }).map(n => n.id)).toEqual([0]);
    expect(() => x.add(note(3, 5, 5))).toThrow();
  });
  it('agrees with a plain search after many changes', () => {
    let seed = 11;
    const rnd = (n: number) => (seed = (seed * 48271) % 2147483647) % n;
    const x = new NoteIndex([]);
    const plain = new Map<number, Note>();
    for (let i = 0; i < 3000; i++) {
      if (rnd(3) === 0 && plain.size) {
        const id = [...plain.keys()][rnd(plain.size)]!;
        x.remove(id);
        plain.delete(id);
      } else {
        const t = rnd(20000);
        const n = note(i, rnd(7), t, rnd(4) ? null : t + rnd(3000));
        x.add(n);
        plain.set(i, n);
      }
      if (i % 20) continue;
      const a = rnd(20000);
      const b = a + rnd(1000);
      const want = [...plain.values()].filter(n => n.time <= b && (n.end ?? n.time) >= a).map(n => n.id).sort((p, q) => p - q);
      expect(x.visible(a, b).map(n => n.id).sort((p, q) => p - q)).toEqual(want);
    }
  });
});
