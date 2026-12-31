import { describe, expect, it, vi } from 'vitest';
import { parseOsu, writeOsu } from '../osu';
import { random, sampleOsu, utf8 } from '../testing/fixtures';
import { STAR_CASES, STAR_LOOKS } from '../testing/star-cases';
import { ChartDoc } from '../time';
import type { Note } from '../types';
import { exportedNotes, starColour, starRating, starText } from '.';
import { legacySort } from './legacy-sort';

const rate = (bytes: Uint8Array): number => {
  const doc = parseOsu(bytes);
  return starRating(exportedNotes(doc, doc.chart.notes)!, doc.chart.keys);
};
/** `Math.pow` of a JS engine and of .NET may differ in the last bit. */
const same = (ours: number, lazers: number): void => expect(Math.abs(ours - lazers)).toBeLessThanOrEqual(lazers * 1e-14);

describe('star rating', () => {
  it.each(Object.keys(STAR_CASES))('is that of lazer: %s', (name) => {
    const { text, stars } = STAR_CASES[name]!;
    same(rate(utf8(text)), stars);
  });

  it('skips a break of days', () => {
    const pow = vi.spyOn(Math, 'pow');
    starRating([0, 100, 2_000_000_000].map((time) => ({ col: 0, time, end: null })), 4);
    const calls = pow.mock.calls.length;
    pow.mockRestore();
    expect(calls).toBeLessThan(5000);
  });

  it('is nothing for what lazer does not open as mania', () => {
    for (const text of [sampleOsu({ mode: 0 }), sampleOsu({ objects: ['36,192,500,129,0,900:0:0:0:0:'] })]) {
      const doc = parseOsu(utf8(text));
      expect(exportedNotes(doc, doc.chart.notes)).toBeNull();
    }
  });
});

describe('the order of an edited chart', () => {
  const places = (notes: readonly { col: number; time: number; end: number | null }[]) => notes.map((n) => [n.time, n.col, n.end]);

  it('is that of the written file', () => {
    let moved = 0;
    for (let seed = 0; seed < 150; seed++) {
      const r = random(seed);
      const row = () => 500 + r.int(12) * 100;
      const taken = new Set<string>();
      const free = (col: number, time: number) => !taken.has(`${col}:${time}`) && !!taken.add(`${col}:${time}`);
      const objects = Array.from({ length: 40 }, () => [r.int(7), row()] as const)
        .filter(([col, time]) => free(col, time))
        .map(([col, time]) => `${Math.floor(((col + 0.5) * 512) / 7)},192,${time},${r.chance(0.3) ? `128,0,${time + r.int(300)}:` : '1,0,'}0:0:0:0:`);
      if (seed % 3 === 0) objects.push('256,192,700,12,0,900,0:0:0:0:', '36,192,900,2,0,L|100:192,1,140');
      const doc = parseOsu(utf8(sampleOsu({ objects })));
      const chart = new ChartDoc(doc.chart);
      for (let n = 0; n < 25; n++) {
        const note: Note | undefined = chart.notes.sorted.length ? r.pick(chart.notes.sorted) : undefined;
        const [col, time] = [r.int(7), row()];
        chart.edit((g) => {
          if (r.chance(0.2) && note) g.remove(note.id);
          else if (!free(col, time)) return;
          else if (r.chance(0.5) && note) g.replace(note.id, { col, time, end: null });
          else g.add({ col, time, end: r.chance(0.3) ? time + 50 : null, line: chart.goneNote(col, time)?.line ?? null });
        });
      }
      const written = parseOsu(writeOsu(doc, chart.notes.sorted));
      const byTime = (a: { time: number }, b: { time: number }): number => a.time - b.time;
      const read = exportedNotes(written, written.chart.notes)!.sort(byTime);
      const ours = exportedNotes(doc, chart.notes.sorted)!.sort(byTime);
      expect(places(ours)).toEqual(places(read));
      if (JSON.stringify(places(ours)) !== JSON.stringify(places(chart.notes.sorted))) moved++;
    }
    expect(moved).toBeGreaterThan(50); // it is not simply the order they have here
  });
});

describe('the old sort', () => {
  it('shuffles equal numbers like .NET', () => {
    const order = Int32Array.from({ length: 9 }, (_, i) => i);
    legacySort(order, () => 0);
    expect([...order]).toEqual([6, 5, 8, 7, 4, 1, 0, 3, 2]);
  });
  it('sorts what makes it give up halving', () => {
    // McIlroy's adversary: it decides during the sort which number is greater, always for the worse
    const n = 3000;
    const values = new Int32Array(n).fill(n);
    let [solid, candidate, compared] = [0, 0, 0];
    legacySort(Int32Array.from({ length: n }, (_, i) => i), (x, y) => {
      if (values[x] === n && values[y] === n) values[x === candidate ? x : y] = solid++;
      if (values[x] === n) candidate = x;
      else if (values[y] === n) candidate = y;
      return values[x]! - values[y]!;
    });
    const order = Int32Array.from(values, (_, i) => i);
    legacySort(order, (a, b) => (compared++, values[a]! - values[b]!));
    expect(Array.from(order, (i) => values[i]!)).toEqual([...values].sort((a, b) => a - b));
    expect(compared).toBeLessThan(n * 200); // halving alone would need n * n / 4
  });
});

describe('looks', () => {
  it.each(STAR_LOOKS)('of %d stars are those of lazer', (stars, background, text, shown) => {
    expect([starColour(stars), starText(stars)]).toEqual([{ background, text }, shown]);
  });
  it('never rounds up', () => expect(['6.99', '0.00', '∞']).toEqual([6.999999, 0.0099, Infinity].map(starText)));
});
