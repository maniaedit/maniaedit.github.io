// usage: node compare.mjs <lazer.jsonl> <ours.jsonl> [show N] [filter-kind]
import { readFileSync } from 'node:fs';
const [L, O] = [2, 3].map(i => readFileSync(process.argv[i], 'utf8').trim().split('\n').map(l => JSON.parse(l)));
const show = +(process.argv[4] ?? 3), only = process.argv[5];
const n = v => typeof v === 'string' && /^-?(NaN|Infinity)$/.test(v) ? Number(v) : v;
const eq = (a, b) => Object.is(n(a) + 0, n(b) + 0) || a === b;
const kinds = new Map(), stats = {};
const bump = (k, by = 1) => (stats[k] = (stats[k] ?? 0) + by);
const say = (k, f, d) => { if (!kinds.has(k)) kinds.set(k, []); kinds.get(k).push([f.split('/').pop(), d]); };
L.forEach((l, i) => {
  const o = O[i], f = l.file;
  bump('files');
  if (l.error || o.error) { if (!(l.error && o.error)) say('error', f, `lazer ${l.error} | ours ${o.error ?? 'reads: ' + JSON.stringify([o.mode, o.readOnly, o.objects.length])}`); return; }
  const editable = o.readOnly.length === 0; const tag = editable ? 'EDITABLE ' : '';
  if (editable) bump('editable');
  if (l.version !== o.version) say(tag + 'version', f, `lazer ${l.version} ours ${o.version}`);
  if ((l.ruleset === 3) !== (o.mode === 3)) { say(tag + 'mode', f, `lazer ${l.ruleset} ours ${o.mode} ${o.readOnly}`); }
  const m = l.meta, x = o.info;
  const pairs = { title: [m.Title, x.title], titleUnicode: [m.TitleUnicode, x.titleUnicode], artist: [m.Artist, x.artist], artistUnicode: [m.ArtistUnicode, x.artistUnicode], creator: [m.Creator, x.creator], difficulty: [m.Version, x.difficulty], preview: [m.PreviewTime, x.previewTime], audio: [m.AudioFile, x.audio], background: [m.BackgroundFile, x.background], beatmapId: [m.BeatmapID, x.beatmapId ?? -1], setId: [m.SetID ?? null, x.beatmapSetId] };
  for (const [k, [a, b]] of Object.entries(pairs)) if (a !== b && !(b === '' && /^(Unknown|Unknown Creator|Normal)$/.test(a))) say('info ' + k, f, `lazer ${JSON.stringify(a)} ours ${JSON.stringify(b)}`);
  if (l.ruleset !== 3 || o.mode !== 3) return;
  bump('mania');
  if (l.keys !== o.keys) say(tag + 'keys', f, `lazer ${l.keys} (CS ${l.diff.CircleSize}) ours ${o.keys}`);
  if (l.convertError) { say(tag + 'convertError', f, l.convertError); }
  // dropped lines
  const ld = l.dropped.join(), od = o.dropped;
  if (l.raw.length !== o.objects.length) say(tag + 'object count', f, `lazer ${l.raw.length} ours ${o.objects.length}`);
  else if (l.notes && l.notes.length !== l.raw.length) say('lazer notes!=raw', f, '');
  else if (l.notes) {
    const kind = { ConvertHitCircle: 'note', ConvertHold: 'note', ConvertSlider: 'slider', ConvertSpinner: 'spinner' };
    let bad = null;
    l.raw.forEach((r, j) => { const [line, k, col, time, end] = o.objects[j]; const h = l.notes[j]; bump('objects');
      const lk = kind[r[0]]; bump(lk);
      const why = lk !== k ? 'kind' : !eq(h[1], time) ? 'time' : l.keys === o.keys && h[0] !== col ? (lk === 'spinner' ? 'spinner column' : 'column') : !(h[2] === null ? end === null : end !== null && eq(h[2], end)) ? (lk === 'note' ? 'end' : lk + ' end') : null;
      if (why) bump('bad ' + why); if (why && !bad) bad = [why, `line ${line + 1}: lazer ${JSON.stringify([r[0], ...h.slice(0, 3)])} ours ${JSON.stringify(o.objects[j])}`]; });
    if (bad) say(tag + 'object ' + bad[0], f, bad[1]);
    if (!o.noteOrderSame) say(tag + 'order', f, '');
  }
  // timing
  const bad = l.timing.length !== o.reds.length || l.timing.some((t, j) => !eq(t[0], o.reds[j][0]) || !eq(t[1], o.reds[j][1]) || t[2] !== o.reds[j][2]);
  bump('red lines', l.timing.length); bump('sv points', l.effect.length);
  if (bad) say(tag + 'red lines', f, `lazer ${JSON.stringify(l.timing).slice(0, 300)} ours ${JSON.stringify(o.reds).slice(0, 300)}`);
  else if (l.timing.some((t, j) => t[3] !== o.reds[j][3])) say(tag + 'omit first bar', f, `lazer ${JSON.stringify(l.timing).slice(0, 300)} ours ${JSON.stringify(o.reds).slice(0, 300)}`);
  const at = (list, t) => { let v = 1; for (const p of list) if (n(p[0]) <= t) v = p[1]; else break; return v; };
  const probe = [...new Set([...l.effect, ...o.svs].map(p => n(p[0])))];
  const off = probe.filter(t => at(l.effect, t) !== at(o.svs, t));
  bump('sv probes', probe.length);
  if (off.length) say(tag + 'sv', f, `${off.length}/${probe.length}, first at ${off[0]}: lazer ${at(l.effect, off[0])} ours ${at(o.svs, off[0])}`);
});
console.log(JSON.stringify(stats));
for (const [k, v] of [...kinds].sort((a, b) => b[1].length - a[1].length)) { if (only && !k.includes(only)) continue; console.log(`\n== ${k}: ${v.length}`); for (const [f, d] of v.slice(0, show)) console.log(`  ${f}  ${d}`); }
