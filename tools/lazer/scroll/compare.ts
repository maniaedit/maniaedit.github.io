import { readFileSync } from 'node:fs';
import { parseOsu } from '../../app/src/core/osu';
import { OpenChart } from '../../app/src/app/song';
import { effectivePoints, scrollTimeRange } from '../../app/src/core/time';
import { PlayDrawer } from '../../app/src/view/play-draw';
import { omittedLines } from '../../app/src/app/notes';
import { PLAY } from '../../app/src/data/config';

const force = process.env.FORCE3 === '1';
const files = process.argv.slice(2);
const S: any = { maps: 0, skipped: 0, errors: [], pairs: 0, onScreen: 0, bars: 0, lns: 0, drawnFrames: 0, drawnNotes: 0, drawnBars: 0, commonBad: [], commonMaxDiff: 0, maxOn: 0, maxOnBy: '', maxOff: 0, ge001: 0, ge1: 0, lnMax: 0, barPosMax: 0, barTimesBad: [], barTimeMax: 0, pairBad: new Map(), cpsMult: 0, noteMismatch: [], lastTimeOther: [], drawMax: 0, drawBad: [], redsBad: [] };
// a stand-in for the browser's canvas: records what the play view paints
const noop = new Proxy(function () {}, { get: (_t, k) => (k === Symbol.toPrimitive ? () => 0 : noop), apply: () => noop }) as any;
(globalThis as any).document = { createElement: () => ({ width: 0, height: 0, getContext: () => new Proxy({}, { get: () => () => noop, set: () => true }) }) };
const DPR = 256;
function paint(W: number, H: number) {
  const calls: any = { images: [], hlines: [], fills: [] };
  const ctx: any = new Proxy({}, { get: (_t, k) => k === 'drawImage' ? (img: any, x: number, y: number, w?: number) => { if (w === undefined) calls.images.push([img, x, y]); } : k === 'fillRect' ? (x: number, y: number, w: number, h: number) => calls.fills.push([x, y, w, h]) : () => {}, set: () => true });
  return { calls, W, H, canvas: { width: W * DPR, height: H * DPR }, ctx, px: (v: number) => Math.round(v * DPR), rect() {}, vLine() {}, hLine: (y: number, w: number, c: string) => calls.hlines.push([y, c]) } as any;
}
for (const f of files) for (const line of readFileSync(f, 'utf8').split('\n')) {
  if (!line) continue;
  const row = JSON.parse(line);
  if (row.map && process.env.SORTED === '1') { const tt = readFileSync(row.map.file, 'utf8').split('[TimingPoints]')[1]?.split('[HitObjects]')[0]?.split('\n').filter(l => /^-?\d/.test(l)).map(l => Number(l.split(',')[0])) ?? []; if (tt.some((t, i) => i > 0 && t < tt[i - 1]!)) { S.unsorted = (S.unsorted ?? 0) + 1; continue; } if (!row.map.reds.length) { S.noRed = (S.noRed ?? 0) + 1; continue; } }
  if (row.skip) { S.skipped++; continue; }
  if (row.error) { S.errors.push(row.file.split('/').pop() + ': ' + row.error); continue; }
  const m = row.map;
  let bytes: Uint8Array; try { bytes = readFileSync(m.file); } catch { S.gone = (S.gone ?? 0) + 1; continue; }
  if (force) bytes = new TextEncoder().encode(new TextDecoder().decode(bytes).replace(/^Mode\s*:\s*\d/m, 'Mode: 3'));
  const doc = parseOsu(new Uint8Array(bytes));
  const oc = new OpenChart({ doc, entry: { index: 0 } } as any);
  const chart = oc.playChart();
  const name = m.file.split('/').pop();
  S.maps++;
  const ourLast = chart.notes.lastTime();
  const theirLast = m.notes.length ? Math.max(...m.notes.map((n: number[]) => n[2])) : null;
  if (ourLast !== theirLast) S.lastTimeOther.push([name, ourLast, theirLast]);
  const { reds } = effectivePoints(doc.chart.points);
  if (JSON.stringify(reds.map(r => [r.time, r.beatLength, r.meter])) !== JSON.stringify(m.reds.map((r: number[]) => r.slice(0, 3)))) S.redsBad.push(name);
  const cd = Math.abs(chart.scroll.commonBeatLength - m.common);
  S.commonMaxDiff = Math.max(S.commonMaxDiff, cd);
  if (cd !== 0) S.commonBad.push([name, chart.scroll.commonBeatLength, m.common]);
  const px = (a: number, b: number) => ((chart.scroll.positionAt(a) - chart.scroll.positionAt(b)) / m.timeRange) * m.length;
  for (const [t, now, p] of m.pairs) {
    S.pairs++;
    const d = Math.abs(px(t, now) + p); // lazer: up is negative
    if (Math.abs(p) <= m.length * 1.2) { S.onScreen++; if (d > S.maxOn) { S.maxOn = d; S.maxOnBy = `${name} t=${t} now=${now} lazer=${-p} ours=${px(t, now)}`; } if (d >= 0.01) S.ge001++; if (d >= 1) { S.ge1++; S.pairBad.set(name, (S.pairBad.get(name) ?? 0) + 1); } }
    else { const r = d / Math.abs(p); if (r > S.maxOff) { S.maxOff = r; S.maxOffBy = `${name} t=${t} now=${now} lazer=${-p} ours=${px(t, now)}`; } }
  }
  for (const [a, b, len] of m.lns) { S.lns++; const o = px(b, a); const r = Math.abs(o - len) / Math.max(1, Math.abs(len) / m.length); if (r > S.lnMax) { S.lnMax = r; S.lnMaxBy = `${name} ${a}-${b} lazer=${len} ours=${o}`; } }
  // measure lines
  for (const [t, now, p] of m.barPairs) if (Math.abs(p) <= m.length * 1.2) { S.bars++; const d = Math.abs(px(t, now) + p); if (d > S.barPosMax) S.barPosMax = d; }
  const last = theirLast ?? 0;
  const ours = chart.measures.map(x => x.exact);
  if (m.barCount <= 20000) {
    const near = (list: number[], t: number, tol: number) => { let lo = 0, hi = list.length; while (lo < hi) { const k = (lo + hi) >> 1; if (list[k]! < t - tol) lo = k + 1; else hi = k; } return lo < list.length && list[lo]! <= t + tol ? Math.abs(list[lo]! - t) : Infinity; };
    const sorted = [...m.bars].sort((a: number, b: number) => a - b), oursS = [...ours].sort((a, b) => a - b);
    const missing = sorted.filter((t: number) => t <= last && near(oursS, t, 0.01) === Infinity), extra = oursS.filter(t => t <= last && near(sorted, t, 0.01) === Infinity);
    const seam = missing.filter((t: number) => m.reds.some((r: number[]) => r[0]! - t > 0 && r[0]! - t <= 2.01));
    const rest = missing.filter((t: number) => !seam.includes(t));
    S.seam = (S.seam ?? 0) + seam.length; S.barAll = (S.barAll ?? 0) + sorted.length;
    if (rest.length || extra.length) S.barTimesBad.push([name, 'missing', rest.length, rest.slice(0, 3), 'extra', extra.length, extra.slice(0, 3), 'red0', m.reds[0], 'redsN', m.reds.length]);
    const after = sorted.filter((t: number) => t > last && near(oursS, t, 0.01) === Infinity).length; if (after) S.barAfterEnd = (S.barAfterEnd ?? 0) + 1;
  }
  // what the play view really paints, against the drawables of lazer
  const speed = 11485 / m.timeRange;
  for (const fr of row.drawn) {
    const p = paint(700, m.length + PLAY.hitFromBottom);
    new PlayDrawer(p).draw(chart, fr.now, speed);
    S.drawnFrames++;
    const noteDev = p.px(PLAY.noteH);
    const ys: number[][] = Array.from({ length: chart.lanes }, () => []);
    for (const [img, x, y] of p.calls.images) if (img.height === noteDev) ys[Math.floor(x / p.px(700 / chart.lanes))]!.push((y + noteDev) / DPR - m.length);
    for (const [col, s, e, y, h] of fr.notes) {
      if (s <= fr.now || y < -m.length || y > 0) continue;
      if (!chart.notes.sorted.some(n => n.col === col && n.time === s)) { S.notInApp = (S.notInApp ?? 0) + 1; continue; }
      S.drawnNotes++;
      const best = Math.min(...ys[col]!.map(v => Math.abs(v - y)), Infinity);
      if (best > S.drawMax && best < Infinity) { S.drawMax = best; S.drawMaxBy = `${name} now=${fr.now} note=${col}@${s} lazerY=${y}`; }
      if (best > 0.5) S.drawBad.push([name, fr.now, col, s, y, ys[col]!.slice(0, 5)]);
    }
    for (const [t, y] of fr.bars) { if (t <= fr.now || t > last || y < -m.length || y > 0) continue; S.drawnBars++; const best = Math.min(...p.calls.hlines.map((v: any) => Math.abs(v[0] - m.length - y)), Infinity); if (best > 0.5) { S.drawBarBad = (S.drawBarBad ?? 0) + 1; if ((S.barEx ??= []).length < 8) S.barEx.push([name, fr.now, t, y, best]); } else S.drawBarMax = Math.max(S.drawBarMax ?? 0, best); }
  }
}
for (const [k, v] of Object.entries(S)) {
  if (v instanceof Map) console.log(k, v.size, process.env.LISTBAD ? [...v.keys()].join(' ') : [...v].slice(0, 20));
  else if (Array.isArray(v)) { console.log(k, v.length); for (const x of v.slice(0, Number(process.env.SHOW ?? 8))) console.log('    ', JSON.stringify(x)); }
  else console.log(k, v);
}
