import { readFileSync } from 'node:fs';
const read = f => readFileSync(f, 'utf8').trim().split('\n').map(l => JSON.parse(l)), S = JSON.stringify;
const L = new Map(read('out/reload.lazer.jsonl').map(o => [o.file, o])), c = {};
for (const e of read('out/reload.jsonl')) { const a = L.get(e.direct).notes.map(n => S(n)).sort(), b = L.get(e.reload).notes.map(n => S(n)).sort(); const k = `${e.kind}: ${S(a) === S(b) ? 'same' : 'hitsounds differ after reopening'}`; c[k] = (c[k] ?? 0) + 1; }
console.log(c);
