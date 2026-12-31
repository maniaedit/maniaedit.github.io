/**
 * Made-up charts and the star rating osu!lazer 2026.1204.0 gives them (calculator version 20241007), as printed by
 * tools/lazer/stars. To add one: write it with 0, run `cases.sh` there, copy the number.
 */
import { xOfColumn } from '../osu/values';
import { sampleOsu, type SampleOptions } from './fixtures';

const note = (keys: number, col: number, time: number): string => `${xOfColumn(col, keys)},192,${time},1,0,0:0:0:0:`;
const hold = (keys: number, col: number, time: number, end: number): string => `${xOfColumn(col, keys)},192,${time},128,0,${end}:0:0:0:0:`;
const times = <T>(count: number, make: (i: number) => T): T[] => Array.from({ length: count }, (_, i) => make(i));
const chart = (keys: number, objects: string[], more: SampleOptions = {}): string => sampleOsu({ keys, objects, ...more });

const stream = (keys: number, count: number, ms: number): string[] => times(count, (i) => note(keys, (i * 3 + (i >> 4)) % keys, 1000 + i * ms));
/** Chords with long notes among them. The lines of a chord go up and down in turn. */
const chords = (keys: number, count: number, ms: number): string[] =>
  times(count, (i) => {
    const lanes = times(keys, (c) => c).filter((c) => (i * 7 + c * 5) % 3 === 0);
    const row = lanes.map((c) => ((i + c) % 4 === 0 ? hold(keys, c, 500 + i * ms, 500 + i * ms + 1.5 * ms + ((i * c) % 40)) : note(keys, c, 500 + i * ms)));
    return i % 2 ? row.reverse() : row;
  }).flat();

/** A long note, and a chord while it is held, from the left and from the right. */
const HELD = [note(7, 6, 500), hold(7, 3, 1000, 1500), note(7, 0, 1250), hold(7, 1, 1250, 1570), hold(7, 5, 1250, 1530)];

export const STAR_CASES: Record<string, { text: string; stars: number }> = {
  'no notes': { text: chart(7, []), stars: 0 },
  'one note': { text: chart(7, [note(7, 3, 1000)]), stars: 0 },
  'two notes': { text: chart(7, [note(7, 3, 1000), note(7, 4, 1100)]), stars: 0.06995822671017383 },
  'a chord of two': { text: chart(7, [note(7, 3, 1000), note(7, 4, 1000)]), stars: 0.072 },
  'a chord, left to right': { text: chart(7, HELD), stars: 0.20745755633937685 },
  'the same chord, right to left': { text: chart(7, [HELD[0]!, HELD[1]!, HELD[4]!, HELD[3]!, HELD[2]!]), stars: 0.20859070956483178 },
  'one lane': { text: chart(4, times(60, (i) => note(4, 2, 1000 + i * 90))), stars: 2.8015952892161264 },
  '4K stream': { text: chart(4, stream(4, 400, 75)), stars: 3.0868946942935405 },
  '7K stream, lines backwards': { text: chart(7, stream(7, 300, 60).reverse()), stars: 3.405073113946961 },
  '7K chords': { text: chart(7, chords(7, 800, 104)), stars: 5.29496907759795 },
  '10K chords': { text: chart(10, chords(10, 300, 62)), stars: 12.753720415954293 },
  '18K chords': { text: chart(18, chords(18, 60, 150)), stars: 8.638131191271972 },
  'ends before their starts': { text: chart(7, times(40, (i) => hold(7, (i * 2) % 7, 1000 + i * 80, 1000 + i * 80 - (i % 3) * 50))), stars: 1.3061902834108476 },
  'long pauses': { text: chart(6, [...stream(6, 50, 50), ...times(3, (i) => note(6, i, 1_000_000 + i * 5000)), note(6, 1, 90_000_000)]), stars: 2.329937089453681 },
  'before 0': { text: chart(5, times(50, (i) => note(5, (i * 2) % 5, -3000 + i * 77))), stars: 1.5404453296778995 },
  'an old file': { text: chart(7, chords(7, 40, 110), { version: 4 }), stars: 3.263465372379019 },
  'between two ms': { text: chart(7, times(80, (i) => (i % 5 ? note(7, (i * 2) % 7, 500 + (i * 100) / 3) : hold(7, (i * 2) % 7, 500 + (i * 100) / 3, 620.7 + (i * 100) / 3)))), stars: 2.7006170419766664 },
  'sliders and spinners': {
    text: chart(8, times(60, (i) => {
      const t = 1000 + i * 120;
      return i % 6 === 0 ? `${xOfColumn(i % 8, 8)},192,${t},2,0,L|300:192,2,140` : i % 6 === 3 ? `256,192,${t},12,${i % 4 ? 4 : 0},${t + 40 * i}` : note(8, (i * 3) % 8, t);
    })),
    stars: 2.1344002893977247,
  },
};

/** Rating, lazer's colour, its colour for text on it, its text. */
export const STAR_LOOKS: [number, string, string, string][] = [
  [0, '#aaaaaa', 'rgba(0, 0, 0, 0.75)', '0.00'],
  [0.1, '#4290fb', 'rgba(0, 0, 0, 0.75)', '0.10'],
  [1.25, '#4fc0ff', 'rgba(0, 0, 0, 0.75)', '1.25'],
  [1.999, '#4fffd5', 'rgba(0, 0, 0, 0.75)', '1.99'],
  [2.75, '#affa53', 'rgba(0, 0, 0, 0.75)', '2.75'],
  [4.2, '#ff8068', 'rgba(0, 0, 0, 0.75)', '4.20'],
  [5.005, '#f94d7b', 'rgba(0, 0, 0, 0.75)', '5.00'],
  [6.4999, '#835dd6', 'rgba(0, 0, 0, 0.75)', '6.49'],
  [6.5, '#835dd6', '#ffd966', '6.50'],
  [7, '#5654ca', '#ffd966', '7.00'],
  [8.999, '#000000', '#ffd966', '8.99'],
  [9, '#000000', '#f6f05c', '9.00'],
  [9.5, '#000000', '#fbbd63', '9.50'],
  [10.6, '#000000', '#ff4e6f', '10.60'],
  [12, '#000000', '#9a57ce', '12.00'],
  [13.37, '#000000', '#6563de', '13.37'],
];
