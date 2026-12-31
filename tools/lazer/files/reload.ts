// app restart: edit, autosave (draft), open again with the kept text (OpenChart as Song does), export. argv: list outdir out.jsonl seeds
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { OpenChart } from '../../../app/src/app/song';
import { parseOsu } from '../../../app/src/core/osu';
import { random } from '../../../app/src/core/testing/fixtures';
const [list, dir, outf, seeds] = process.argv.slice(2) as [string, string, string, string];
mkdirSync(dir, { recursive: true }); const out: string[] = []; let k = 0;
for (const f of readFileSync(list, 'utf8').split('\n').filter(Boolean)) for (let s = 0; s < +seeds; s++) {
  const diff = { doc: parseOsu(new Uint8Array(readFileSync(f))) } as any; if (diff.doc.readOnly.length) break;
  const r = random(s * 37 + 9001), a = new OpenChart(diff), c = a.chart;
  for (let i = 0; i < [1, 5][s % 2]!; i++) c.edit(g => { const n = r.pick(c.notes.sorted); if (!n) return;
    if (s % 4 < 2) { const t = n.time + 5 + r.int(90); if (!c.notes.sorted.some(m => m.col === n.col && m.time === t)) g.replace(n.id, { time: t, end: n.end === null ? null : n.end + t - n.time }); }
    else { const row = c.notes.sorted.filter(m => m.time === n.time); for (const m of row) g.replace(m.id, { col: 6 - m.col }); } });
  if (a.untouched) continue;
  const direct = a.bytes(), kept = a.draft();
  const b = new OpenChart(diff, kept); const again = b.bytes();
  const p = `${dir}/${String(k++).padStart(4, '0')}`; writeFileSync(p + 'direct.osu', direct); writeFileSync(p + 'reload.osu', again);
  out.push(JSON.stringify({ f, kind: s % 4 < 2 ? 'move' : 'mirror', direct: p + 'direct.osu', reload: p + 'reload.osu', same: Buffer.compare(direct, again) === 0 }));
}
writeFileSync(outf, out.join('\n') + '\n');
