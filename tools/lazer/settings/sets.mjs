// The exported sets through lazer's importer, over the set they were made from, then every difficulty saved by lazer's editor.
// Usage: node sets.mjs <out folder of gen> <runner.dll> [how many]
import { spawn } from 'node:child_process';
import { existsSync, readFileSync, rmSync } from 'node:fs';

const [dir, dll, most = 40] = process.argv.slice(2);
const index = JSON.parse(readFileSync(`${dir}/index.json`, 'utf8')).filter(c => 'set' in c);
const seeds = [...new Set(index.map(c => c.set))].filter(s => s < most && existsSync(`${dir}/sets/${s}.after.osz`));
const run = args => new Promise(done => {
  let out = '';
  const p = spawn('dotnet', [dll, ...args]);
  p.stdout.on('data', d => (out += d));
  p.on('close', () => done(out));
});
let bad = 0;
const counts = { sets: 0, difficulties: 0, saved: 0, 'saved under the same file name': 0 };
const check = (what, a, b) => {
  if (JSON.stringify(a) !== JSON.stringify(b) && ++bad < 20) console.log('DIFFERS', what, '\n  lazer:', JSON.stringify(a)?.slice(0, 500), '\n  want: ', JSON.stringify(b)?.slice(0, 500));
};
async function one(seed) {
  const cases = index.filter(c => c.set === seed);
  const root = `${dir}/st${seed}`;
  rmSync(root, { recursive: true, force: true });
  const out = await run([root, 'offline', `import:${dir}/sets/${seed}.before.osz`, `import:${dir}/sets/${seed}.after.osz`, 'state', 'full']);
  rmSync(root, { recursive: true, force: true });
  const editor = await run([root, 'offline', `import:${dir}/sets/${seed}.after.osz`, ...cases.map(c => `rename:${c.name}|${c.name}`)]);
  rmSync(root, { recursive: true, force: true });
  counts.sets++;
  const full = out.split('\n').filter(l => l.startsWith('FULL ')).map(l => JSON.parse(l.slice(5)));
  // With an ID the new set takes the place of the old one, else it is added beside it. The same file again is the same set.
  const uploaded = seed % 2 === 0;
  const nothing = readFileSync(`${dir}/sets/${seed}.before.osz`).equals(readFileSync(`${dir}/sets/${seed}.after.osz`));
  check(`${seed}: live sets`, Number(/sets: (\d+) live/.exec(out)?.[1]), uploaded || nothing ? 1 : 2);
  for (const c of cases) {
    counts.difficulties++;
    const f = full.findLast(x => x.path === c.file && x.name === c.name);
    if (!f) { check(`${seed} ${c.name}`, full.map(x => [x.path, x.name]), [c.file, c.name]); continue; }
    const or = (a, b) => (b === '' && a === 'Unknown' ? '' : a);
    check(`${seed} ${c.name}`, [or(f.Title, c.title), f.TitleUnicode, or(f.Artist, c.artist), f.ArtistUnicode, f.Creator, f.Source, f.Tags, f.PreviewTime, f.audio, f.bg], [c.title, c.titleUnicode, c.artist, c.artistUnicode, c.creator, c.source, c.tags, c.preview, true, true]);
    if (c.mania) check(`${seed} ${c.name}: chart`, [f.hp, f.od, f.keys, f.notes.length, typeof f.stars], [c.hp, c.od, c.keys, c.notes.length, 'number']);
  }
  const saves = editor.split('\n').filter(l => /renamed to|THROWN/.test(l));
  check(`${seed}: saves`, saves.length, cases.length);
  saves.forEach((l, i) => {
    if (l.includes('THROWN')) { check(`${seed} ${cases[i].name}: saving`, l, 'saved'); return; }
    counts.saved++;
    if (l.trim() === `renamed to ${cases[i].file}`) counts['saved under the same file name']++;
    else if (cases[i].made && !['title', 'artist'].some(k => cases[i][k] === '')) check(`${seed}: file name`, l.trim().slice(11), cases[i].file);
  });
}
const queue = [...seeds];
await Promise.all([1, 2, 3, 4].map(async () => { while (queue.length) await one(queue.shift()); }));
console.log(counts);
console.log(bad ? `${bad} differ` : 'all the same');
process.exitCode = bad ? 1 : 0;
