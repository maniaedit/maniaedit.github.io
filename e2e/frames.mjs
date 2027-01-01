// More pictures than the page's 60 a second, where a worker gets more frames than the page. Usage: node e2e/frames.mjs [part of a name]
import path from 'node:path';
import { writeFileSync } from 'node:fs';
import { clickWav, closeCore, core, packed, TMP } from './fixtures.mjs';
import { assert, chromium, finish, open, openChart, openFile, pool, sleep, test } from './lib.mjs';

const browser = await chromium.launch();
const { zip, fixtures: f } = await core();
const x = lane => Math.floor((lane + .5) * 512 / 7), beats = Array.from({ length: 72 }, (_, i) => 1000 + i * 250);
const file = path.join(TMP, 'frames.osz');
writeFileSync(file, zip.writeZip(null, new Map(), [
  { name: 'a.osu', data: f.utf8(f.sampleOsu({ timing: ['1000,500,4,2,0,60,1,0', '6000,-50,4,2,0,60,0,0'], audio: 'song.mp3', objects: beats.map((t, i) => i % 9 ? `${x(i * 3 % 7)},192,${t},1,0,0:0:0:0:` : `${x(i * 3 % 7)},192,${t},128,0,${t + 600}:0:0:0:0:`) })) },
  { name: 'song.mp3', data: new Uint8Array(packed(clickWav(beats, 19), 'mp3')) },
]));
/** The cap of Chrome on Android: the page keeps its 60, the worker has 120. `stop` in ms: no frame comes from then on, until `until`. What the worker was told last is window.__job. */
const host = ({ hz = 120, stop = Infinity, until = Infinity, worker = '' } = {}) => `
  const B = Blob, clock = 'const T0=Date.now(),S=performance.now(),G=${1000 / hz};let N=0;self.requestAnimationFrame=f=>{const n=N=Math.max(N,Math.floor((performance.now()-S)/G))+1;return setTimeout(function go(){const t=S+n*G;performance.now()-S>${stop}&&performance.now()-S<${until}?setTimeout(go,20):f(performance.now()-S>${stop}?performance.now():t)},S+n*G-performance.now())};';
  window.Blob = function (parts, o) { return new B(o?.type === 'text/javascript' ? [clock, ...parts] : parts, o); };
  const post = Worker.prototype.postMessage; window.__told = 0; Worker.prototype.postMessage = function (m) { window.__job = m; window.__told++; post.call(this, m); };
  ${worker === 'refused' ? `window.Worker = class { constructor() { throw new DOMException('no', 'SecurityError'); } };` : worker === 'fails' ? `window.Worker = class { constructor() { setTimeout(() => this.onerror(new Event('error', { cancelable: true })), 30); } postMessage() {} };` : worker === 'none' ? 'delete window.Worker; delete HTMLCanvasElement.prototype.transferControlToOffscreen;' : ''}
  addEventListener('DOMContentLoaded', () => setTimeout(() => { const w = window.__app.work, draw = w.frame.bind(w); window.__L = []; w.frame = t => { draw(t); window.__L.push([t, performance.now(), w.frames.free, w.playTime, w.paint.canvas.style.opacity]); }; }));`;
const spy = () => { window.__starts = []; const s = AudioBufferSourceNode.prototype, start = s.start; s.start = function (when, from) { window.__ctx = this.context; window.__starts.push([this.buffer.duration, when, from]); return start.call(this, when, from); }; };

const jobs = [];
const run = (name, opts, fn) => jobs.push(() => test(name, async () => {
  const c = await open(browser, { dpr: 2 }); await c.page.addInitScript(spy); await c.page.addInitScript({ content: host(opts) }); if (opts.kept) await c.page.addInitScript(k => localStorage.setItem('chart7-file-trial', JSON.stringify(k)), opts.kept); await c.page.reload();
  await openFile(c.page, file); await openChart(c.page); await sleep(900); await fn(c); assert.deepStrictEqual(c.errors, [], 'console errors'); assert.deepStrictEqual(c.requests, [], 'network requests'); await c.context.close();
}));
const q = (a, p) => [...a].sort((p, q) => p - q)[Math.min(a.length - 1, Math.floor(a.length * p))];
/** The pictures of the next `ms`. */
const pictures = async (page, ms) => { await page.evaluate(() => { window.__L.length = 0; }); await sleep(ms); const L = await page.evaluate(() => window.__L), gaps = L.slice(1).map((l, i) => l[0] - L[i][0]); return { n: L.length, free: L.filter(l => l[2]).length, mid: q(gaps, .5), p95: q(gaps, .95), wait: Math.max(0, ...L.slice(1).map((l, i) => l[1] - L[i][1])), same: gaps.filter(g => g < 1).length, L }; };
const apart = page => page.evaluate(async () => { const w = window.__app.work, all = []; const [, when, from] = window.__starts.filter(s => s[0] > 1).at(-1); for (let i = 0; i < 20; i++) { await new Promise(requestAnimationFrame); all.push(w.playTime - (from + window.__ctx.currentTime - when) * 1000); } return all.sort((a, b) => a - b)[10]; });
const at = page => page.evaluate(() => ({ job: window.__job, told: window.__told, pictures: window.__L.length, seen: getComputedStyle(document.getElementById('cv')).opacity }));
const report = async c => { await c.page.locator('#work [data-report]').tap(); await c.page.waitForSelector('#report.on'); return c.page.locator('#reportText').inputValue(); };

for (const sv of [false, true])
  run(`PLAY ${sv ? 'with' : 'without'} SV has the worker's 120 pictures a second, in step with the sound`, { kept: { sv, speed: 8 } }, async c => {
    const { page, T } = c; await T.goTo(3000); await T.tapEl('#play'); await sleep(900); const p = await pictures(page, 2000), off = await apart(page); console.log(`       ${p.n / 2} pictures/s, gap ${p.mid.toFixed(1)}/${p.p95.toFixed(1)} ms, ${off.toFixed(1)} ms off`);
    assert(p.n > 190 && p.free === p.n && p.mid < 9 && !p.same, JSON.stringify({ ...p, L: 0 })); assert(Math.abs(off) < 25, `${off} ms out of step`); assert.strictEqual((await at(page)).seen, '0');
    // what the eye gets: each picture carries its number in the colour of a corner
    await page.evaluate(() => { const w = window.__app.work, end = w.paint.end.bind(w.paint); window.__n = 0; w.paint.end = () => { const g = w.paint.ctx, n = ++window.__n; g.globalAlpha = 1; g.fillStyle = `rgb(${n & 255},${n >> 8},7)`; g.fillRect(0, 0, 60, 60); end(); }; }); await sleep(300);
    const before = await page.evaluate(() => window.__n), png = (await page.screenshot({ clip: { x: 4, y: (await T.state()).G.top + 4, width: 8, height: 8 } })).toString('base64'), after = await page.evaluate(() => window.__n);
    const seen = await page.evaluate(async b => { const i = await createImageBitmap(await (await fetch(`data:image/png;base64,${b}`)).blob()), g = new OffscreenCanvas(8, 8).getContext('2d'); g.drawImage(i, 0, 0); const [r, gr, bl] = g.getImageData(4, 4, 1, 1).data; return [r + gr * 256, bl]; }, png);
    assert.strictEqual(seen[1], 7); assert(seen[0] >= before - 4 && seen[0] <= after, `${seen[0]} on the screen of ${before} to ${after}`);
    await T.tapEl('#stopHere'); await sleep(300); const s = await at(page); assert.strictEqual(s.seen, '1'); assert.strictEqual(s.job, 0); await sleep(400); assert.strictEqual((await at(page)).pictures, s.pictures, 'nothing is drawn at rest');
    const text = await report(c); assert.match(text, /\nplay frames \d+ · draw [\d.]+\/[\d.]+\/[\d.]+ ms · gap 8\.\d\/[\d.]+ ms · late [\d.]+ % · worker \d+ page \d+ · uneven [\d.]+ ms\nscreen page 16\.\d worker 8\.\d ms · plays 1 · seeks 0\n/);
  });
run('both canvases get the same picture to the pixel, in EDIT and in PLAY', {}, async c => {
  const { page, T } = c; const same = () => page.evaluate(() => { const w = window.__app.work, take = free => { w.frames.cancel(); w.frames.free = free; w.frame(performance.now()); w.frames.free = false; const d = w.paint.ctx.getImageData(0, 0, w.paint.canvas.width, w.paint.canvas.height).data; return [d, w.paint.ctx]; }, [a, ga] = take(true), [b, gb] = take(false); let n = 0; for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) n++; return [n, ga !== gb, a.length > 1e6]; });
  await T.goTo(4000); assert.deepStrictEqual(await same(), [0, true, true]); await T.tapEl('#play'); await page.waitForSelector('#work.play'); await page.evaluate(() => { const w = window.__app.work; w.player.time = () => 5000; }); await sleep(100); assert.deepStrictEqual(await same(), [0, true, true]); await page.evaluate(() => { const w = window.__app.work; delete w.player.time; });
});
run('EDIT: the finger has the frames of the page, the glide after it those of the worker; then nothing is drawn', {}, async c => {
  const { page, T } = c; await T.goTo(9000); const { G } = await T.state(), X = G.left + 200, Y = G.top + 300; const fling = async dy => { await T.down(1, X, Y); for (let i = 1; i <= 8; i++) await T.move(1, X, Y + dy * i / 8), await sleep(8); };
  await fling(-200); await T.up(1); await T.settle(); await sleep(200); // the first glide counts both
  await page.evaluate(() => { window.__L.length = 0; window.__texts = 0; new MutationObserver(l => { window.__texts += l.length; }).observe(document.querySelector('#where span'), { childList: true, characterData: true, subtree: true }); }); await fling(200); let L = await page.evaluate(() => window.__L); assert(L.length > 2 && L.every(l => !l[2]), 'the finger'); assert.strictEqual((await at(page)).seen, '1');
  await T.up(1); await sleep(150); assert.strictEqual((await at(page)).job, 2); await T.down(2, X, Y); await sleep(40); assert.strictEqual((await at(page)).seen, '1', 'a finger stops it, on the page'); await T.up(2); await T.settle(); await sleep(150);
  await fling(-200); await T.up(1); const p = await pictures(page, 250); assert(p.free > 20 && p.mid < 9, `${p.free} ${p.mid}`); await T.settle(); await sleep(150); const s = await at(page); assert.deepStrictEqual([s.job, s.seen], [0, '1'], 'what stays is on the canvas of the page'); await sleep(500); const e = await at(page); assert.deepStrictEqual([e.pictures, e.told], [s.pictures, s.told], 'at rest');
  const [texts, text, line] = await page.evaluate(() => [window.__texts, document.querySelector('#where span').textContent, window.__app.work.state().line]); assert(texts < 40, `${texts} times the time`); const [m, sec] = text.split('  ·')[0].split(':').map(Number); assert(Math.abs((m * 60 + sec) * 1000 - line) < 1.1, `${text} at ${line}`);
});
run('a screen that gives the page all it has is left to the page', { hz: 60 }, async c => { const { page, T } = c; await T.goTo(3000); await T.tapEl('#play'); await sleep(900); const p = await pictures(page, 1000); assert.strictEqual(p.free, 0); assert(p.n > 50); assert.strictEqual((await at(page)).seen, '1'); });
for (const worker of ['refused', 'fails', 'none'])
  run(`a worker that is not to be had (${worker}): the page's frames, and no word of it`, { worker }, async c => { const { page, T } = c; await T.goTo(3000); await T.tapEl('#play'); await sleep(900); const p = await pictures(page, 1000); assert.strictEqual(p.free, 0); assert(p.n > 50 && p.n < 64 && !p.same, `${p.n}`); await T.tapEl('#stopHere'); await sleep(200); const s = await at(page); await sleep(300); assert.strictEqual((await at(page)).pictures, s.pictures); });
run('a worker that falls silent: the page goes on within a moment, one picture at a time, and takes the ticks again when they come', { stop: 6000, until: 9000 }, async c => {
  const { page, T } = c; await T.goTo(3000); await T.tapEl('#play'); await sleep(700); const p = await pictures(page, 8500), from = p.L.findIndex((l, i) => i && p.L[i - 1][2] && !l[2]), back = p.L.findIndex((l, i) => i > from && l[2]);
  assert(from > 0 && back > from, `${from} ${back} of ${p.n}`); const mid = p.L.slice(from, back), gap = q(mid.slice(1).map((l, i) => l[0] - mid[i][0]), .5); assert(gap > 15 && gap < 18, `${gap}`); assert(p.wait < 400, `stood still for ${p.wait} ms`); assert(mid.every(l => l[4] !== '0'), 'seen'); assert(p.same < 2, `${p.same} twice`); assert(p.L.slice(back).filter(l => l[2]).length > 50); const off = await apart(page); assert(Math.abs(off) < 25, `${off} ms out of step`);
});
run('a page that is not seen has no ticks, and has them again in the next PLAY', {}, async c => {
  const { page, T } = c; await T.goTo(3000); await T.tapEl('#play'); await sleep(900); const hide = v => page.evaluate(v => { Object.defineProperty(document, 'hidden', { configurable: true, get: () => v }); document.dispatchEvent(new Event('visibilitychange')); }, v);
  assert.strictEqual((await at(page)).job, 2); await hide(true); await sleep(100); const s = await at(page); assert.deepStrictEqual([s.job, s.seen], [0, '1']); await sleep(300); assert.strictEqual((await at(page)).told, s.told);
  await hide(false); await sleep(400); for (const where of ['#stopHere', '#stopBack']) { await T.tapEl('#play'); await page.waitForSelector('#work.play'); await sleep(900); const b = await pictures(page, 500); assert(b.free > 45, `${b.free}`); await T.tapEl(where); await sleep(450); }
});
run('a page that is late draws the newest tick, not all of them', {}, async c => {
  const { page, T } = c; await T.goTo(3000); await T.tapEl('#play'); await sleep(900); const n = await page.evaluate(async () => { window.__L.length = 0; const t0 = performance.now(); while (performance.now() < t0 + 80); await new Promise(r => setTimeout(r, 40)); return window.__L.filter(l => l[1] > t0 + 80 && l[1] < t0 + 110).map(l => Math.round(l[0] - t0)); });
  assert(n.length <= 6 && n.filter(t => t < 60).length <= 1, `${n}`);
});
run('another size while it plays: drawn at once, and on both', {}, async c => {
  const { page, T } = c; await T.goTo(3000); await T.tapEl('#play'); await sleep(900); await page.setViewportSize({ width: 360, height: 640 }); await page.waitForFunction(() => window.__app.work.paint.W === 360); await sleep(500);
  assert.deepStrictEqual(await page.evaluate(() => { const { paint: p } = window.__app.work, [a, b] = ['cv', 'cvBelow'].map(i => document.getElementById(i).getBoundingClientRect()); return [p.ctx.canvas.width, p.ctx.canvas.height, b.width, b.height].join() === [p.canvas.width, p.canvas.height, a.width, a.height].join() && p.ctx.canvas !== p.canvas; }), true); assert((await pictures(page, 500)).free > 45); assert.strictEqual((await at(page)).seen, '0');
});
run('the phone took the pictures away: notes, lights and strip are made and drawn again by themselves', { kept: { sv: true, speed: 8 } }, async c => {
  const { page, T } = c; await T.goTo(4000); // as when the browser's GPU process dies: every canvas is empty, then the event comes
  const lose = () => page.evaluate(() => { const w = window.__app.work, heads = [...w.paint.heads.values()].flatMap(m => [...m.values()]), made = [...heads, w.strip.base, ...(w.playDrawer.sprites?.note ?? []), ...(w.playDrawer.sprites?.receptor ?? []), ...w.light.beam, ...w.light.glow]; for (const cv of [...made, w.strip.canvas, w.paint.canvas]) cv.width = cv.width; for (const cv of [w.strip.canvas, w.paint.canvas]) cv.dispatchEvent(new Event('contextlost')), cv.dispatchEvent(new Event('contextrestored')); return [heads.length, made.length]; });
  const shot = () => page.screenshot({ clip: { x: 0, y: 44, width: 384, height: 500 } }); let before = await shot(); assert((await lose())[0] > 0); await sleep(150); assert(before.equals(await shot()), 'EDIT');
  await T.tapEl('#play'); await page.waitForSelector('#work.play'); await page.evaluate(() => { window.__app.work.player.time = () => 5000; }); await sleep(400); before = await shot(); assert((await lose())[1] > 20); await sleep(300); assert(before.equals(await shot()), 'PLAY'); await page.evaluate(() => { const w = window.__app.work; delete w.player.time; });
});
await pool(jobs, 2);
await browser.close(); await closeCore(); finish();
