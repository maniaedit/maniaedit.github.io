/**
 * Made-up charts for the star rating. Usage: node gen.mjs <out folder> <count> <seed>
 * Writes `<out>/*.osu` and `<out>/list.txt`; `songs` adds songs edited by the app: what it says of them, and what it exports.
 */
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { Song } from '../../../src/app/song';
import { xOfColumn } from '../../../src/core/osu';
import { random, sampleOsu, utf8 } from '../../../src/core/testing/fixtures';
import { openOsz, writeZip } from '../../../src/core/zip';

const [out, count, seed, songs] = [process.argv[2]!, Number(process.argv[3]), Number(process.argv[4]), Number(process.argv[5] ?? 0)];
type R = ReturnType<typeof random>;
rmSync(out, { recursive: true, force: true });
mkdirSync(out, { recursive: true });
const list: string[] = [];
const put = (name: string, bytes: Uint8Array): void => {
  writeFileSync(`${out}/${name}.osu`, bytes);
  list.push(`${out}/${name}.osu`);
};

const note = (x: number, t: number | string): string => `${x},192,${t},1,0,0:0:0:0:`;
const hold = (x: number, t: number | string, e: number | string): string => `${x},192,${t},128,0,${e}:0:0:0:0:`;
function shuffle<T>(r: R, all: T[]): T[] {
  for (let i = all.length - 1; i > 0; i--) {
    const j = r.int(i + 1);
    [all[i], all[j]] = [all[j]!, all[i]!];
  }
  return all;
}

const KINDS = ['chords', 'walls', 'jacks', 'stream', 'random', 'fractions', 'tiny', 'odd', 'converts', 'breaks', 'far', 'long'] as const;

function lines(r: R, kind: (typeof KINDS)[number], keys: number): string[] {
  const x = (c: number): number => xOfColumn(c, keys);
  const rows: string[][] = [];
  const free = new Float64Array(keys).fill(-1e9);
  let t = kind === 'far' ? r.pick([-2147483647, -400000, -3000, 1000]) : r.int(2000);
  const size = kind === 'tiny' ? r.int(4) : kind === 'long' ? 10000 + r.int(4000) : r.pick([20, 100, 400, 1500, 4000]);
  const beat = r.pick([500, 400, 333.333333333333, 300, 60000 / 222.22]);
  const step = beat / r.pick([1, 2, 4, 4, 6, 8]);
  let exact = t;
  for (let done = 0; done < size; ) {
    const lanes = shuffle(r, Array.from({ length: keys }, (_, c) => c));
    const chord = kind === 'chords' ? 1 + r.int(keys) : kind === 'stream' ? 1 : kind === 'jacks' ? 1 + r.int(3) : 1 + r.int(r.pick([1, 2, 4, keys]));
    const row: string[] = [];
    for (const lane of kind === 'jacks' ? lanes.sort((a, b) => a - b).slice(0, chord) : lanes.slice(0, chord)) {
      if (free[lane]! >= t && kind !== 'odd' && !r.chance(0.02)) continue;
      const at = kind === 'fractions' && r.chance(0.5) ? t + r.pick([0.5, 0.25, 0.1, 0.4999, 0.9, 1 / 3]) : t;
      const long = r.chance(kind === 'walls' ? 0.8 : kind === 'jacks' || kind === 'stream' ? 0.05 : 0.25);
      if (kind === 'converts' && r.chance(0.15)) {
        const sound = r.pick([0, 4, 8]);
        row.push(r.chance(0.5)
          ? `${x(lane)},192,${at},2,${sound},${r.pick(['L|300:192', 'B|100:100|200:200|300:100', 'P|100:100|200:50'])},${1 + r.int(4)},${r.pick([35, 70, 140.5, 333.3333])}`
          : `256,192,${at},12,${sound},${at + r.pick([-5, 0, 50, 99, 100, 101, 700, 3000])},0:0:0:0:`);
      } else if (long) {
        // walls end together or a few ms apart, around the 30 ms that count
        let e: number = at + r.pick([1, 2, step, step * 2, step * 4, step * 3 + r.int(60) - 30, 1000]);
        if (kind !== 'fractions') e = Math.round(e);
        if (kind === 'odd') e = r.pick([at, at - 1, at - 500, at + 1, e]);
        free[lane] = e;
        row.push(hold(x(lane), at, e));
      } else {
        free[lane] = at;
        row.push(note(x(lane), at));
      }
      done++;
    }
    if (row.length === 0) done++;
    rows.push(row);
    exact += kind === 'random' ? r.int(300) : kind === 'odd' ? r.pick([0, 0, 1, 2, 50]) : step * r.pick([1, 1, 1, 1, 2]);
    if (kind === 'breaks' && r.chance(0.02)) exact += r.pick([5000, 60000, 400000, 700000, 5_000_000]);
    if (kind === 'far' && r.chance(0.01)) exact = Math.min(2147480000, exact + r.pick([1e6, 1e9, 2e9]));
    t = Math.floor(exact);
  }
  // Rows may stand anywhere, and lines within a row in any order.
  const mess = r.int(4);
  if (mess === 0) return shuffle(r, rows.flat());
  if (mess === 1) return rows.map((row) => row.sort((a, b) => parseInt(a) - parseInt(b))).flat();
  return rows.flat();
}

function chart(r: R, i: number): string {
  const kind = KINDS[i % KINDS.length]!;
  const keys = r.chance(0.9) ? 4 + r.int(7) : 1 + r.int(18);
  const size = r.chance(0.9) ? keys : r.pick([`${keys}.4`, `${keys}.5`, `${keys - 1}.5`, ` ${keys} `, '0', '-3', '99', 'x', '']);
  return sampleOsu({
    keys: size, version: r.pick(kind === 'odd' || kind === 'fractions' ? [14, 128, 5, 4, 3] : [14, 14, 128, 12]), objects: lines(r, kind, keys),
    difficulty: kind,
  }).replace('HPDrainRate:8', `HPDrainRate:${r.int(101) / 10}`).replace('OverallDifficulty:8', `OverallDifficulty:${r.int(101) / 10}`);
}

for (let i = 0; i < count; i++) put(`${KINDS[i % KINDS.length]}-${i}`, utf8(chart(random(seed * 1_000_003 + i), i)));

const said: object[] = [];
for (let i = 0; i < songs; i++) {
  const r = random(seed * 7_000_003 + i);
  const files = [0, 1, 2].map((d) => ({ name: `${d}.osu`, data: utf8(chart(r, i * 5 + d).replace(/^Version:.*/m, `Version:v${d}`)) }));
  let song = new Song('s', writeZip(null, new Map(), files), 'k');
  const all = (): number[] => song.difficulties.filter((d) => d.doc).map((d) => d.entry.index);
  for (let n = 1 + r.int(30); n > 0; n--) {
    const index = r.pick(all());
    song.stars(index); // must not get stuck on what it said before
    const settings = song.settings(index);
    const what = r.int(20);
    if (what === 0) settings?.set('od', r.int(101) / 10);
    else if (what === 1) settings?.set('hp', r.int(101) / 10);
    else if (what === 2) song.setKeys(index, 4 + r.int(7));
    else if (what === 3 && song.canCopy(index) && all().length < 6) song.copy(index, song.suggestName(index, 'copy'));
    else if (what === 4 && song.canBlank(index) && all().length < 6) song.blank(index, 4 + r.int(7), song.suggestName(index, 'blank'));
    else if (what === 5 && song.isMade(index)) song.remove(index);
    else if (what === 6) song = new Song('s', song.bytes, 'k', structuredClone(song.keep()));
    else if (what === 7) song.chart(index).chart.undo();
    else if (song.chart(index).editable) edit(r, song, index);
  }
  openOsz(song.export()).difficulties.forEach((d, n) => {
    put(`song-${i}-${n}`, d.doc!.original);
    said.push({ file: list.at(-1), stars: song.stars(song.difficulties[n]!.entry.index) });
  });
}

/** Mostly onto times that are taken, for the order within a chord is what can go wrong. */
function edit(r: R, song: Song, index: number): void {
  const { chart } = song.chart(index);
  const { sorted } = chart.notes;
  const later = (t: number): number => Math.min(2147483647, t + 1 + r.int(900)); // lazer drops a line with more
  chart.edit((g) => {
    for (let n = 1 + r.int(12); n > 0; n--) {
      const some = sorted.length ? r.pick(sorted) : null;
      const time = some && r.chance(0.7) ? some.time : r.int(20000);
      const col = r.int(chart.keys);
      if (sorted.some((o) => o.col === col && o.time === time)) continue;
      const target = sorted.length ? r.pick(sorted) : null;
      const what = target ? r.int(5) : 0;
      if (what === 0) g.add({ col, time, end: r.chance(0.3) ? later(time) : null, line: chart.goneNote(col, time)?.line ?? null });
      else if (what === 1) g.remove(target!.id);
      else if (what === 2) g.replace(target!.id, { col });
      else if (what === 3) g.replace(target!.id, { col, time, end: target!.end === null ? null : later(time) });
      else g.replace(target!.id, { end: r.chance(0.5) ? null : later(target!.time) });
    }
  });
}

writeFileSync(`${out}/list.txt`, `${list.join('\n')}\n`);
writeFileSync(`${out}/said.jsonl`, said.map((s) => JSON.stringify(s)).join('\n'));
