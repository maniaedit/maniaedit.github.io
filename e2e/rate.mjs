// The sound at other rates (src/app/song-sound.ts) on a real audio clock: what comes out is recorded sample by sample.
import { writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import path from 'node:path';
import { build } from 'vite';
import { ROOT, TMP } from './fixtures.mjs';
import { assert, chromium, finish, test } from './lib.mjs';

const entry = path.join(TMP, 'rate.ts');
writeFileSync(entry, ['app/song-sound', 'core/rate/index'].map(f => `export * from '${ROOT}/src/${f}';`).join('\n'));
const made = await build({ root: ROOT, configFile: false, logLevel: 'error', build: { write: false, lib: { entry, name: 'Rate', formats: ['iife'] } } });
// The recorder is an AudioWorklet out of a blob: that works on http, but not in a page opened as a file.
const server = createServer((_, res) => res.writeHead(200, { 'content-type': 'text/html' }).end(`<!doctype html><meta charset=utf-8><script>${made[0].output[0].code}</script>`));
await new Promise(r => server.listen(0, '127.0.0.1', r));
const browser = await chromium.launch({ args: ['--autoplay-policy=no-user-gesture-required'] });

/** In the page: made-up songs, and a recorder behind the sound. */
function setup() {
  const W = window;
  W.song = (ctx, kind, seconds) => {
    const hz = ctx.sampleRate, n = Math.round(hz * seconds), two = kind !== 'clicks', b = ctx.createBuffer(two ? 2 : 1, n, hz), L = b.getChannelData(0), R = two ? b.getChannelData(1) : null, at = [];
    if (kind === 'sine') for (let i = 0; i < n; i++) { L[i] = .4 * Math.sin(2 * Math.PI * 440 * i / hz); R[i] = -.2 * Math.sin(2 * Math.PI * 440 * i / hz); }
    else for (let t = .1, k = 0; t < seconds - .2; t += 1 / 12, k++) { // 16ths of 180 BPM
      const a = Math.round(t * hz); at.push(a);
      for (let i = 0; i < hz * .03; i++) { const s = i / hz; L[a + i] += .6 * Math.sin(2 * Math.PI * (k % 4 ? 2200 : 1500) * s) * Math.exp(-s * 300) * Math.min(1, i / 8); }
      if (R) for (let i = 0; i < hz * .5 && a + i < n && k % 4 === 0; i++) { const s = i / hz, v = .15 * (Math.sin(2 * Math.PI * 110 * s) + Math.sin(2 * Math.PI * 277.2 * s)) * Math.exp(-s * 4) * Math.min(1, s * 300); L[a + i] += v; R[a + i] += v; }
    }
    return { b, at };
  };
  W.recorder = async ctx => {
    const url = URL.createObjectURL(new Blob([`registerProcessor('rec', class extends AudioWorkletProcessor { n = 0; process([i]) { this.port.postMessage([currentFrame - this.n, this.n, i[0]?.slice()]); this.n += 128; return true; } })`], { type: 'text/javascript' }));
    await ctx.audioWorklet.addModule(url);
    const node = new AudioWorkletNode(ctx, 'rec', { channelCount: 1, channelCountMode: 'explicit', channelInterpretation: 'discrete' }), got = [];
    node.port.onmessage = e => got.push(e.data); node.connect(ctx.destination);
    return { node, sound: () => {
      // currentFrame is now and then that of the block before: what most of the neighbours say counts
      const x = new Float32Array(Math.max(...got.map(g => g[0] + g[1])) + 256);
      got.forEach(([, n, v], i) => { const o = got.slice(Math.max(0, i - 10), i + 11).map(g => g[0]).sort((a, b) => a - b); if (v) x.set(v, n + o[o.length >> 1]); }); return x;
    } };
  };
  W.wait = s => new Promise(r => setTimeout(r, s * 1000));
  W.busy = ms => { const t = performance.now(); while (performance.now() - t < ms); };
}
async function page(slow = 1) {
  const p = await browser.newPage(); await p.goto(`http://127.0.0.1:${server.address().port}/`); await p.evaluate(setup);
  if (slow > 1) await (await p.context().newCDPSession(p)).send('Emulation.setCPUThrottlingRate', { rate: slow });
  return p;
}

for (const hz of [44100, 48000]) await test(`no gap and no click in a tone, whatever the rate does, ${hz} Hz`, async () => {
  const p = await page();
  const r = await p.evaluate(async hz => {
    const ctx = new AudioContext({ sampleRate: hz }); await ctx.resume(); const rec = await recorder(ctx), { b } = song(ctx, 'sine', 30);
    const s = new Rate.SongSound(ctx, rec.node, b), when = ctx.currentTime + .1, changes = []; s.start(when, 1, 100);
    for (const [rate, sec] of [[75, .5], [70, .02], [65, .02], [60, .01], [55, .3], [200, .5], [100, .6], [105, .3], [25, .6], [100, .05], [150, .4], [100, .8]]) { await wait(sec); changes.push([rate, s.setRate(rate) - ctx.currentTime]); }
    await wait(.6); const end = ctx.currentTime; const ahead = s.ahead; s.stop(); await wait(.2);
    const x = rec.sound(), from = Math.round(when * hz) + 2, to = Math.floor(end * hz) - 500; let worst = 0, place = 0, quiet = 0, run = 0;
    for (let i = from; i < to; i++) { const d = Math.abs(x[i + 1] - 2 * x[i] + x[i - 1]); if (d > worst) { worst = d; place = i / hz; } run = Math.abs(x[i]) < 1e-4 ? run + 1 : 0; quiet = Math.max(quiet, run); }
    await ctx.close(); return { worst, bound: .4 * (2 * Math.PI * 440 / hz) ** 2, place, quiet, changes, ahead, seconds: (to - from) / hz };
  }, hz);
  assert.ok(r.worst < r.bound * 1.5, `a step of ${(r.worst / r.bound).toFixed(2)} times the tone at ${r.place}`);
  assert.ok(r.quiet < 4, 'silence inside'); assert.strictEqual(r.ahead, null ?? Infinity); // at 1.00x it is one node again
  assert.ok(r.changes.every(c => c[1] > 0 && c[1] < .1), JSON.stringify(r.changes));
  await p.close();
});

/** Where the strokes of a song come out, against where the clock says. */
const strokes = (rates, stall, kind) => async ([slow]) => {
  const p = await page(slow);
  const r = await p.evaluate(async ({ rates, stall, kind }) => {
    const ctx = new AudioContext({ sampleRate: 48000 }); await ctx.resume(); const hz = 48000, rec = await recorder(ctx), { b, at } = song(ctx, kind, 40);
    const s = new Rate.SongSound(ctx, rec.node, b), line = [[ctx.currentTime + .1, 0, rates[0][0]]]; s.start(line[0][0], 0, rates[0][0]); let least = Infinity, cost = 0;
    const timer = setInterval(() => { if (stall) busy(stall); least = Math.min(least, s.ahead); }, stall ? stall + 60 : 50);
    for (const [i, [rate, sec]] of rates.entries()) { if (i) { const t = performance.now(), T = s.setRate(rate), [w, f, r] = line.at(-1); cost = Math.max(cost, performance.now() - t); line.push([T, f + (T - w) * r / 100, rate]); } await wait(sec); }
    clearInterval(timer); const end = ctx.currentTime; s.stop(); await wait(.3); const x = rec.sound(); await ctx.close();
    const due = a => { let p = line[0]; for (const q of line) if (q[1] <= a / hz) p = q; return p[0] + (a / hz - p[1]) / (p[2] / 100); };
    // the stroke itself: where its first ms fits the recording best
    const near = Math.min(40, 37 / Math.max(...rates.map(r => r[0])) * 100), n = 72, err = [], twice = [], lost = []; const bufs = b.getChannelData(0);
    for (const a of at) { const T = due(a) * hz; if (T / hz > end - .1) break; if (line.some(l => Math.abs(l[0] * hz - T) < 0)) continue; const w = bufs.slice(a, a + n); let ww = 0; for (const v of w) ww += v * v;
      const c = new Float32Array(Math.round(near * 2 * 48) + 1); for (let d = 0; d < c.length; d++) { let s = 0, e = 1e-9; const o = Math.round(T + d - near * 48); if (o < 0) continue; for (let i = 0; i < n; i++) { s += w[i] * x[o + i]; e += x[o + i] ** 2; } c[d] = s / Math.sqrt(ww * e) * Math.min(1, Math.sqrt(e / ww)); }
      let top = 0; c.forEach((v, d) => { if (v > c[top]) top = d; }); if (c[top] < .7) { lost.push(a); continue; } err.push((Math.round(T + top - near * 48) - T) / 48);
      if (c.some((v, d) => v > .7 && Math.abs(d - top) > 96)) twice.push(a); }
    err.sort((p, q) => Math.abs(p) - Math.abs(q)); return { n: err.length, lost: lost.length, twice: twice.length, half: Math.abs(err[err.length >> 1]), most: Math.abs(err[Math.floor(err.length * .95)]), max: Math.abs(err.at(-1)), mean: err.reduce((p, q) => p + q, 0) / err.length, least, cost };
  }, { rates, stall, kind });
  await p.close(); return r;
};
const show = r => Object.entries(r).map(([k, v]) => `${k} ${v === null ? '-' : Math.round(v * 100) / 100}`).join(', ');
const good = (r, most = 12) => { console.log('       ' + show(r)); assert.ok(r.n > 20); assert.deepStrictEqual([r.lost, r.twice], [0, 0]); assert.ok(r.most < 5 && r.max < most); };
for (const rate of [25, 50, 75, 90, 105, 150, 200]) await test(`every stroke once and in its place at ${rate / 100}x`, async () => good(await strokes([[rate, rate < 50 ? 10 : 5]], 0, 'band')([1])));
await test('a page that stands still for 250 ms again and again is not heard', async () => { const r = await strokes([[200, 2], [75, 2], [150, 2], [50, 2]], 250, 'band')([1]); good(r); assert.ok(r.least > .2, `only ${r.least} s left`); });
await test('the same on a CPU that is 6 times slower', async () => { const r = await strokes([[200, 2], [75, 2], [150, 2], [50, 2]], 250, 'clicks')([6]); good(r, 20) /* when a change falls 20 ms before a stroke, that one is 12.14 ms off: see "Right after a change" in docs/core.md */; assert.ok(r.least > 0, `only ${r.least} s left`); });
await test('many changes while a finger drags', async () => good(await strokes([[100, .5], ...Array.from({ length: 30 }, (_, i) => [95 - i * 2, .03]), [40, 1], ...Array.from({ length: 30 }, (_, i) => [45 + i * 5, .03]), [100, 2]], 0, 'band')([1]), 20)); // right behind a change there is no time to put a stroke in its place
await browser.close();
server.close();
finish();
