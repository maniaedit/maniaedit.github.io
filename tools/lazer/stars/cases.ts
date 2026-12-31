/** What lazer says of the frozen table in src/core/testing/star-cases.ts. Usage: node cases.mjs write <folder> | read <folder> */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { STAR_CASES } from '../../../src/core/testing/star-cases';

const [what, dir] = process.argv.slice(2) as [string, string];
const names = Object.keys(STAR_CASES);
if (what === 'write') {
  mkdirSync(dir, { recursive: true });
  names.forEach((name, i) => writeFileSync(`${dir}/${i}.osu`, STAR_CASES[name]!.text));
  writeFileSync(`${dir}/list.txt`, names.map((_, i) => `${dir}/${i}.osu`).join('\n'));
  writeFileSync(`${dir}/looks.txt`, [0, 0.1, 1.25, 1.999, 2.75, 4.2, 5.005, 6.4999, 6.5, 7, 8.999, 9, 9.5, 10.6, 12, 13.37].join('\n'));
} else {
  const read = (file: string): unknown[] => readFileSync(`${dir}/${file}`, 'utf8').trim().split('\n').map((l) => JSON.parse(l) as unknown);
  (read('stars.jsonl') as { stars: number; error?: string }[]).forEach((a, i) => console.log(names[i], a.stars, a.error ?? '', Object.is(a.stars, STAR_CASES[names[i]!]!.stars) ? 'as in the table' : 'NOT IN THE TABLE'));
  for (const [stars, ...look] of read('looks.jsonl') as [number, number[], number[], string][]) console.log(stars, ...look.map((c) => (Array.isArray(c) ? c.map((v) => Math.round(v * 100) / 100).join(' ') : c)));
}
