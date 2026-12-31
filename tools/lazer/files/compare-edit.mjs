// usage: node compare-edit.mjs <original.lazer.jsonl> <edited.lazer.jsonl> <edits.jsonl> [show]
import { readFileSync } from 'node:fs';
const read = f => readFileSync(f, 'utf8').trim().split('\n').map(l => JSON.parse(l));
const before = new Map(read(process.argv[2]).map(o => [o.file, o])), after = new Map(read(process.argv[3]).map(o => [o.file, o])), edits = read(process.argv[4]), show = +(process.argv[5] ?? 4);
const stats = {}, kinds = new Map(); const bump = (k, n = 1) => (stats[k] = (stats[k] ?? 0) + n);
const say = (k, e, d) => { bump('PROBLEM ' + k); if (!kinds.has(k)) kinds.set(k, []); kinds.get(k).push([e.edited ?? e.file, e.file, e.ops?.join(' ').slice(0, 80), d]); };
const S = JSON.stringify;
const PLAIN = 'hitnormal|normal||0|False|True|FalseFalse|';
for (const e of edits) {
  if (e.skipped) { bump('view-only files'); continue; }
  if (e.failed) { say('writeOsu refused', e, e.failed); continue; }
  const b = before.get(e.file), a = after.get(e.edited);
  bump('edits'); bump('operations', e.ops.length);
  if (b.error || b.convertError || b.ruleset !== 3) { bump('original is refused by lazer'); continue; }
  if (a.error || a.convertError) { say('edited file refused', e, a.error ?? a.convertError); continue; }
  for (const k of ['version', 'ruleset', 'keys', 'meta', 'diff', 'misc', 'timing', 'effect', 'difficulty', 'sample', 'story']) if (S(a[k]) !== S(b[k])) say('changed ' + k, e, `${S(b[k]).slice(0, 200)} -> ${S(a[k]).slice(0, 200)}`);
  if (a.dropped.length !== b.dropped.length) say('dropped lines', e, `${b.dropped.length} -> ${a.dropped.length}`);
  // lazer's i-th object of the original is our i-th line, when both read the same lines
  if (b.raw.length !== e.was.length || b.raw.some((r, i) => Number(r[2]) !== e.was[i][3])) { bump('original read differently (see compare.mjs)'); 
    // still: everything the app did not touch must stay
  }
  const sameRead = b.raw.length === e.was.length && b.raw.every((r, i) => Number(r[2]) === e.was[i][3]);
  const want = new Map(e.want.filter(w => w[0] !== null).map(w => [w[0], w]));
  const wantSig = e.want.map(w => S([w[1], w[2], w[3]]));
  const sig = n => S([n[0], n[1], n[2]]);
  if (sameRead) {
    bump('compared');
    const stay = [], moved = [], fixed = [];
    e.was.forEach((w, i) => { const n = b.notes[i]; if (w[1] !== 'note') { stay.push(S(n)); fixed.push(sig(n)); return; }
      const x = want.get(w[0]); if (!x) { bump('deleted'); return; }
      if (x[1] === w[2] && x[2] === w[3] && x[3] === w[4]) stay.push(S(n)); else moved.push([x, n, b.own[i]]); });
    // 1. the notes are exactly the wanted ones plus the sliders and spinners
    const got = a.notes.map(sig).sort(), exp = [...wantSig, ...fixed].sort();
    if (S(got) !== S(exp)) { const g = new Set(got), x = new Set(exp); say('notes', e, `extra ${S(got.filter(v => !x.has(v)).slice(0, 3))} missing ${S(exp.filter(v => !g.has(v)).slice(0, 3))} counts ${got.length}/${exp.length}`); }
    // 2. untouched objects: identical with samples, in the same order
    let j = 0; const rest = []; a.notes.forEach((n, i) => { if (j < stay.length && S(n) === stay[j]) j++; else rest.push([n, a.own[i]]); });
    bump('untouched notes', stay.length);
    if (j !== stay.length) say('untouched notes', e, `only ${j} of ${stay.length} found in order; next ${stay[j]}`);
    // 3. moved or resized notes keep what their line says about hitsounds
    for (const [x, n, said] of moved) { bump('changed notes'); const at = rest.findIndex(([r, s]) => sig(r) === S([x[1], x[2], x[3]]) && S(s) === S(said));
      if (at < 0) say('hitsound of a changed note', e, `${S(n)} ${S(said)} wanted ${S(x)} -> ${S(rest.filter(([r]) => r[1] === x[2]))}`); else rest.splice(at, 1); }
    // 4. new notes: plain hitnormal, volume and bank from the timing
    for (const r of rest) { bump('new notes'); if (S(r[1]) !== S([PLAIN])) say('sound of a new note', e, S(r)); }
  }
  // also where our reading of other lines differs: what left and what came is exactly the edit
  const bag = new Map(); for (const n of b.notes) { const k = S(n); bag.set(k, (bag.get(k) ?? 0) + 1); }
  const came = []; for (const n of a.notes) { const k = S(n), h = bag.get(k) ?? 0; if (h) bag.set(k, h - 1); else came.push(sig(n)); }
  const left = [...bag].flatMap(([k, h]) => Array(h).fill(sig(JSON.parse(k))));
  const touched = [], wanted = e.want.filter(w => w[0] === null).map(w => S(w.slice(1)));
  for (const w of e.was) { if (w[1] !== 'note') continue; const x = want.get(w[0]); if (x && x[1] === w[2] && x[2] === w[3] && x[3] === w[4]) continue; touched.push(S(w.slice(2))); if (x) wanted.push(S(x.slice(1))); }
  // a note deleted and put back in the same place with the same sound shows as no difference
  const minus = (l, m) => { l = [...l]; for (const v of m) { const i = l.indexOf(v); if (i >= 0) l.splice(i, 1); } return l.sort(); };
  bump('diff checked');
  if (S(minus(came, left)) !== S(minus(wanted, touched)) || S(minus(left, came)) !== S(minus(touched, wanted))) say('difference is not the edit', e, `left ${S(minus(left, came)).slice(0, 200)} came ${S(minus(came, left)).slice(0, 200)} | edit removes ${S(minus(touched, wanted)).slice(0, 200)} adds ${S(minus(wanted, touched)).slice(0, 200)}`);
}
console.log(S(stats));
for (const [k, v] of kinds) { console.log(`\n== ${k}: ${v.length}`); for (const d of v.slice(0, show)) console.log('  ' + d.join('  ')); }
