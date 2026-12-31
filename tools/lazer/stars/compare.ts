/**
 * The app beside lazer. Usage:
 *   node compare.mjs asks <list.txt> <maths-in.txt>                 powers and exponentials the app needs
 *   node compare.mjs stars <lazer.jsonl> <maths-in> <maths-out>     every rating, with the powers of this machine's JS
 *                                                                   engine and then with .NET's: those must be the same doubles
 *   node compare.mjs lists <lists.txt>                              lists for the old sort, some made to defeat it
 *   node compare.mjs sorts <lists.txt> <lazer.txt>
 *   node compare.mjs colours <lazer.jsonl>
 */
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { parseOsu } from '../../../src/core/osu';
import { STARS } from '../../../src/core/numbers';
import { legacySort } from '../../../src/core/stars/legacy-sort';
import { random } from '../../../src/core/testing/fixtures';
import { exportedNotes, starColour, starRating, starText } from '../../../src/core/stars';

const [what, a, b, c] = process.argv.slice(2) as [string, string, string, string];
const lines = (file: string): string[] => readFileSync(file, 'utf8').split('\n').filter(Boolean);
const number = (v: unknown): number => Number(v); // "NaN" and "Infinity" are texts in JSON
const engine = { pow: Math.pow, exp: Math.exp };
const read = (file: string): { notes: ReturnType<typeof exportedNotes>; keys: number } => {
  const doc = parseOsu(new Uint8Array(readFileSync(file)));
  return { notes: exportedNotes(doc, doc.chart.notes), keys: doc.chart.keys };
};

if (what === 'asks') {
  const asked = new Set<string>();
  Math.pow = (x, y) => (asked.add(`pow ${x} ${y}`), engine.pow(x, y));
  Math.exp = (x) => (asked.add(`exp ${x}`), engine.exp(x));
  for (const file of lines(a)) {
    const { notes, keys } = read(file);
    if (notes) starRating(notes, keys);
  }
  writeFileSync(b, [...asked].join('\n'));
} else if (what === 'stars') {
  const answers = lines(c).map(Number);
  const known = new Map(lines(b).map((ask, i) => [ask, answers[i]!]));
  let missing = 0;
  const answer = (ask: string, own: () => number): number => known.get(ask) ?? (missing++, own());
  const count: Record<string, number> = { files: 0, 'not rated by either': 0, 'same with .NET powers': 0, 'same with own powers': 0, 'same text and colour': 0, 'bad': 0, 'lazer failed': 0 };
  let [worst, most, over] = [0, 0, 0];
  const lazer = new Map<string, number>();
  for (const line of lines(a)) {
    const { file, stars: theirs, error, notes: given } = JSON.parse(line) as { file: string; stars?: unknown; error?: string; notes?: [number, unknown, unknown][] };
    const { notes, keys } = read(file);
    count.files!++;
    if (theirs === undefined) {
      if (error) count['lazer failed']!++;
      if (!notes) count['not rated by either']!++;
      else console.log('only we rate', file.split('/').pop(), error);
      continue;
    }
    const wanted = number(theirs);
    lazer.set(file, wanted);
    if (!notes) {
      count.bad!++;
      console.log('only lazer rates', file, wanted);
      continue;
    }
    if (given) {
      const ours = [...notes].sort((p, q) => p.time - q.time).map((n) => [n.col, n.time, n.end]);
      const at = given.findIndex((g, i) => !ours[i] || ours[i][0] !== g[0] || ours[i][1] !== number(g[1]) || ours[i][2] !== (g[2] === null ? null : number(g[2])));
      if (at >= 0 || given.length !== ours.length) console.log('notes differ', file.split('/').pop(), at, JSON.stringify(given[at]), JSON.stringify(ours[at]));
    }
    Object.assign(Math, engine);
    const own = starRating(notes, keys);
    Math.pow = (x, y) => answer(`pow ${x} ${y}`, () => engine.pow(x, y));
    Math.exp = (x) => answer(`exp ${x}`, () => engine.exp(x));
    const exact = starRating(notes, keys);
    Object.assign(Math, engine);
    if (Object.is(exact, wanted)) count['same with .NET powers']!++;
    else {
      count.bad!++;
      if (count.bad! < 20) console.log('DIFFERENT', file.split('/').pop(), notes.length, keys, wanted, exact);
    }
    if (Object.is(own, wanted)) count['same with own powers']!++;
    else worst = Math.max(worst, Math.abs(own - wanted) / wanted);
    if (starText(own) === starText(wanted) && JSON.stringify(starColour(own)) === JSON.stringify(starColour(wanted))) count['same text and colour']!++;
    else console.log('OTHER TEXT', file.split('/').pop(), own, wanted);
    most = Math.max(most, notes.length);
    if (Number.isFinite(wanted)) over = Math.max(over, wanted);
  }
  console.log(count, { 'largest relative difference with own powers': worst, 'most notes': most, 'highest rating': over, 'maths missing': missing });
  const said = `${dirname(lines(a).length ? (JSON.parse(lines(a)[0]!) as { file: string }).file : a)}/said.jsonl`;
  if (existsSync(said)) {
    const all = lines(said).map((s) => JSON.parse(s) as { file: string; stars: number | null });
    const bad = all.filter((s) => {
      const own = lazer.get(s.file);
      return own === undefined ? s.stars !== null : s.stars === null ? Number.isFinite(own) : Math.abs(s.stars - own) > own * 1e-12;
    });
    console.log(`songs edited in the app: ${all.length} difficulties, ${bad.length} rated differently after export`, bad.slice(0, 5));
  }
} else if (what === 'lists') {
  const r = random(1);
  const lists: Int32Array[] = [];
  for (let i = 0; i < 600; i++) {
    const n = r.pick([1, 2, 3, 5, 17, 100, 1000, 5000]);
    const [kinds, slope] = [r.pick([1, 2, 5, 50, 1000, 1e6]), r.pick([0, 0, 1, 10])];
    lists.push(Int32Array.from({ length: n }, (_, k) => r.int(kinds) + k * slope));
  }
  for (const n of [100, 300, 1000, 5000, 20000]) for (const kinds of [1, 2, 7, 40, 1000]) {
    // The rounds until the sort gives up only look at the small numbers; what is left for the heapsort has many equal ones.
    lists.push(killer(n).map((v) => (v < 80 ? v : 80 + ((v * 7919) % kinds))));
  }
  writeFileSync(a, lists.map((l) => l.join()).join('\n'));
} else if (what === 'sorts') {
  const theirs = lines(b);
  const sorted = (list: number[]): string => {
    const order = Int32Array.from(list, (_, i) => i);
    legacySort(order, (x, y) => list[x]! - list[y]!);
    return order.join();
  };
  let [bad, heap] = [0, 0];
  lines(a).forEach((line, i) => {
    const list = line.split(',').map(Number);
    const ours = sorted(list);
    if (ours !== theirs[i]) bad++;
    const depth = STARS.sortDepth;
    Object.assign(STARS, { sortDepth: 1e9 });
    if (sorted(list) !== ours) heap++;
    Object.assign(STARS, { sortDepth: depth });
  });
  console.log(`sorts: ${theirs.length}, ${bad} different; ${heap} of them came out of the heapsort in an order of its own`);
} else if (what === 'colours') {
  let bad = 0;
  const all = lines(a);
  for (const line of all) {
    const [stars, back, text, shown] = JSON.parse(line) as [number, number[], number[], string];
    const css = ([r, g, b, alpha]: number[]): string => (alpha === 1 ? `#${[r, g, b].map((v) => Math.round(v!).toString(16).padStart(2, '0')).join('')}` : `rgba(${r}, ${g}, ${b}, ${alpha})`);
    const ours = [starColour(stars).background, starColour(stars).text, starText(stars)];
    const theirs = [css(back), css(text), shown];
    if (ours.join() !== theirs.join() && ++bad < 20) console.log(stars, ours, theirs, back);
  }
  console.log(`colours and texts: ${all.length}, ${bad} different`);
}

/** A list this sort halves as badly as can be: McIlroy, "A Killer Adversary for Quicksort". */
function killer(n: number): Int32Array {
  const values = new Int32Array(n).fill(n);
  let [solid, candidate] = [0, 0];
  legacySort(Int32Array.from({ length: n }, (_, i) => i), (x, y) => {
    if (values[x] === n && values[y] === n) values[x === candidate ? x : y] = solid++;
    if (values[x] === n) candidate = x;
    else if (values[y] === n) candidate = y;
    return values[x]! - values[y]!;
  });
  return values;
}
