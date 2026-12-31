// usage: node driver.mjs gen <dir> <count> <seed> | probes <dir> | ours <list> <out.jsonl> | edit <list> <dir> <seeds> <out.jsonl>
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { parseOsu, writeOsu, type OsuDoc } from '../../../app/src/core/osu';
import { ChartDoc, effectivePoints } from '../../../app/src/core/time';
import { omittedLines } from '../../../app/src/app/notes';
import { random } from '../../../app/src/core/testing/fixtures';
import type { Note } from '../../../app/src/core/types';
import { genFile } from './gen';
import { probes } from './probes';

const [cmd, a, b, c, d] = process.argv.slice(2) as string[];
const lines = (f: string) => readFileSync(f, 'utf8').split('\n').filter(Boolean);
const num = (_: string, v: unknown) => (typeof v === 'number' && !Number.isFinite(v) ? String(v) : v);
const bytesOf = (f: string) => new Uint8Array(readFileSync(f));

function dump(file: string, doc: OsuDoc) {
  const { reds, svs } = effectivePoints(doc.chart.points);
  const omit = omittedLines(doc);
  const kind = new Map(doc.issues.map(i => [i.line, i]));
  const noteAt = new Map(doc.chart.notes.map(n => [n.line, n]));
  const order = [...doc.objects].sort((x, y) => x.time - y.time);
  return {
    file, version: doc.chart.version, mode: doc.chart.mode, keys: doc.chart.keys, readOnly: doc.readOnly, info: doc.info,
    // every readable object in lazer's order: [line, kind, col, time, end]
    objects: order.map(o => { const n = noteAt.get(o.line); const i = kind.get(o.line);
      return n ? [o.line, 'note', n.col, n.time, n.end] : [o.line, i!.kind, i!.col, i!.time, i!.end]; }),
    noteOrderSame: JSON.stringify(doc.chart.notes.map(n => n.line)) === JSON.stringify(order.filter(o => noteAt.has(o.line)).map(o => o.line)),
    dropped: doc.issues.filter(i => i.kind.startsWith('unreadable')).map(i => i.line + 1),
    reds: reds.map(r => [r.time, r.beatLength, r.meter, omit.has(r.line)]), svs: svs.map(s => [s.time, s.sv]),
  };
}

if (cmd === 'gen') {
  mkdirSync(a!, { recursive: true });
  for (let i = 0; i < +b!; i++) writeFileSync(`${a}/g${String(i).padStart(5, '0')}.osu`, genFile(+c! * 100003 + i, i % 4 === 0 ? 'plain' : i % 4 === 1 ? 'mild' : 'odd'));
} else if (cmd === 'probes') {
  mkdirSync(a!, { recursive: true });
  probes().forEach(([name, bytes], i) => writeFileSync(`${a}/p${String(i).padStart(3, '0')} ${name.replace(/[^\w .,:;+=()\[\]-]/g, '_')}.osu`, bytes));
} else if (cmd === 'ours') {
  writeFileSync(b!, lines(a!).map(f => { try { return JSON.stringify(dump(f, parseOsu(bytesOf(f))), num); } catch (e) { return JSON.stringify({ file: f, error: String(e) }); } }).join('\n') + '\n');
} else if (cmd === 'edit') {
  mkdirSync(b!, { recursive: true });
  const out: string[] = [];
  let n = 0;
  for (const f of lines(a!)) for (let s = 0; s < +c!; s++) {
    const doc = parseOsu(bytesOf(f));
    if (doc.readOnly.length) { out.push(JSON.stringify({ file: f, skipped: doc.readOnly })); break; }
    const r = random(n * 104729 + s + 990001);
    const chart = new ChartDoc(doc.chart);
    const done: string[] = [];
    const place = new Set(doc.chart.notes.map(x => `${x.col}:${x.time}`));
    const maxT = Math.max(1000, ...doc.chart.notes.map(x => x.end ?? x.time).filter(x => x < 1e8)), minT = Math.min(0, ...doc.chart.notes.map(x => x.time).filter(x => x > -1e8));
    const time = () => (r.chance(0.35) && chart.notes.sorted.length ? r.pick(chart.notes.sorted).time : minT + r.int(maxT - minT + 2000));
    const len = () => 1 + r.int(r.pick([3, 60, 500, 4000]));
    const free = (col: number, t: number) => !place.has(`${col}:${t}`);
    const step = [1, 1, 3, 12, 60][s % 5]!;
    for (let k = 0; k < step; k++) {
      const all = chart.notes.sorted;
      const op = all.length === 0 ? 0 : r.int(9);
      chart.edit(g => {
        const note = all.length ? r.pick(all) : null;
        const put = (x: Omit<Note, 'id' | 'line'> & { line?: number | null }) => { if (free(x.col, x.time)) { place.add(`${x.col}:${x.time}`); g.add(x); } };
        if (op === 0) { const col = r.int(7), t = time(); put({ col, time: t, end: null, line: chart.goneNote(col, t)?.line ?? null }); }
        else if (op === 1) { const t = time(); put({ col: r.int(7), time: t, end: t + len() }); }
        else if (op === 2) { g.remove(note!.id); place.delete(`${note!.col}:${note!.time}`); }
        else if (op === 3 || op === 4) {
          const col = op === 3 ? note!.col : r.int(7), t = r.chance(0.5) ? note!.time + r.int(200) - 100 : time();
          if (!free(col, t)) return;
          place.delete(`${note!.col}:${note!.time}`); place.add(`${col}:${t}`);
          g.replace(note!.id, { col, time: t, end: note!.end === null ? null : t + Math.max(1, note!.end - note!.time) });
        } else if (op === 5) g.replace(note!.id, { end: note!.time + len() });
        else if (op === 6) g.replace(note!.id, { end: null });
        else if (op === 7) { // mirror a stretch
          const from = r.int(all.length), part = all.slice(from, from + 1 + r.int(12)); if (new Set(all.filter(x => part.some(p => p.time === x.time))).size !== part.length) return;
          for (const p of part) place.delete(`${p.col}:${p.time}`);
          for (const p of part) { place.add(`${6 - p.col}:${p.time}`); g.replace(p.id, { col: 6 - p.col }); }
        } else { // copy and paste
          const from = r.int(all.length), part = all.slice(from, from + 1 + r.int(8)); const by = time() - part[0]!.time;
          for (const p of part) put({ col: p.col, time: p.time + by, end: p.end === null ? null : p.end + by });
        }
      });
      done.push('add addLN del move moveCol lengthen toTap mirror paste'.split(' ')[op]!);
      if (r.chance(0.08)) { chart.undo(); place.clear(); for (const x of chart.notes.sorted) place.add(`${x.col}:${x.time}`); done.push('undo'); }
    }
    const notes = chart.notes.sorted;
    let bytes: Uint8Array;
    try { bytes = writeOsu(doc, notes); } catch (e) { out.push(JSON.stringify({ file: f, ops: done, failed: String(e) })); continue; }
    const path = `${b}/e${String(n++).padStart(5, '0')}.osu`;
    writeFileSync(path, bytes);
    out.push(JSON.stringify({ file: f, edited: path, ops: done, want: notes.map(x => [x.line, x.col, x.time, x.end]), was: dump(f, doc).objects }));
  }
  writeFileSync(d!, out.join('\n') + '\n');
}
