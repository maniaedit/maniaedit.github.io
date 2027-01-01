// A finger on the chart while it plays moves the place. Usage: node e2e/play-drag.mjs [part of a name]
import path from 'node:path';
import { writeFileSync } from 'node:fs';
import { clickWav, closeCore, core, packed, TMP } from './fixtures.mjs';
import { assert, chromium, finish, open, openChart, openFile, pool, sleep, test } from './lib.mjs';

const browser = await chromium.launch();
const { zip, fixtures: f } = await core();
const x = lane => Math.floor((lane + .5) * 512 / 7), beats = Array.from({ length: 72 }, (_, i) => 1000 + i * 250);
const timing = ['1000,400,4,2,0,60,1,0', '6000,-50,4,2,0,60,0,0', '8000,-1000,4,2,0,60,0,0', '9000,300,4,2,0,60,1,0'];
const file = path.join(TMP, 'drag.osz');
writeFileSync(file, zip.writeZip(null, new Map(), [
  { name: 'a.osu', data: f.utf8(f.sampleOsu({ timing, audio: 'song.mp3', objects: beats.map((t, i) => `${x(i * 3 % 7)},192,${t},1,0,0:0:0:0:`) })) },
  { name: 'song.mp3', data: new Uint8Array(packed(clickWav(beats, 19), 'mp3')) },
]));
const spy = () => { window.__starts = []; const s = AudioBufferSourceNode.prototype, start = s.start; s.start = function (when, from) { window.__ctx = this.context; window.__starts.push([this.buffer.duration, when, from]); return start.call(this, when, from); }; };

const jobs = [];
const run = (name, opts, fn) => jobs.push(() => test(name, async () => {
  const c = await open(browser, { dpr: 2, ...opts }); await c.page.addInitScript(spy); if (opts.kept) await c.page.addInitScript(k => localStorage.setItem('chart7-file-trial', JSON.stringify(k)), opts.kept); await c.page.reload();
  await openFile(c.page, file); await openChart(c.page); await sleep(1100); await fn(c); assert.deepStrictEqual(c.errors, [], 'console errors'); assert.deepStrictEqual(c.requests, [], 'network requests'); await c.context.close();
}));
const play = async (c, from) => { await c.T.goTo(from); await c.T.tapEl('#play'); await c.T.playing(); };
const look = page => page.evaluate(() => { const w = window.__app.work, p = w.player; return { playing: !!p, scrubbing: !!p?.scrubbing, gliding: w.drag.gliding, time: w.playTime, starts: window.__starts.filter(s => s[0] > 1).length, notes: w.cur.open.chart.notes.sorted.length }; });
/** How far picture and sound are apart while it plays, ms: the middle of some pictures. */
const apart = page => page.evaluate(async () => { const w = window.__app.work, all = []; const [, when, from] = window.__starts.filter(s => s[0] > 1).at(-1); for (let i = 0; i < 20; i++) { await new Promise(requestAnimationFrame); all.push(w.playTime - (from + window.__ctx.currentTime - when) * 1000); } return all.sort((a, b) => a - b)[10]; });
const again = async page => { await page.waitForFunction(() => !window.__app.work.player.scrubbing); };

for (const r of [50, 100, 150])
  run(`without SV a note goes where the finger goes, at ${r / 100}x, and the song goes on from there`, {}, async c => {
    const { page, T } = c; await page.evaluate(r => window.__app.work.setRate(r), r); await play(c, 9000); const { G, ppb, beat } = await T.state(), X = G.left + 200, Y = G.top + 200;
    await T.down(1, X, Y); await sleep(200); assert.strictEqual((await look(page)).scrubbing, false, 'a finger that lies there is no drag'); await T.move(1, X, Y + 17); await sleep(60); const a = await look(page); assert(a.scrubbing);
    await sleep(200); assert.strictEqual((await look(page)).time, a.time, 'it stands while it is held');
    await T.glide(1, X, Y + 17, X, Y + 167, 10); await sleep(150); const b = await look(page); assert(Math.abs((b.time - a.time) * ppb / beat - 150) < .1, `${(b.time - a.time) * ppb / beat} px`);
    await T.glide(1, X, Y + 167, X, Y - 33, 10); await sleep(150); const d = await look(page); assert(Math.abs((d.time - a.time) * ppb / beat + 50) < .1); assert.strictEqual(d.starts, a.starts, 'no sound meanwhile');
    await T.up(1); await again(page); await sleep(700); const e = await look(page); if (r === 100) assert.strictEqual(e.starts, a.starts + 1); // other rates play short pieces
    assert(e.time > d.time + 300 * r / 100 && e.time < d.time + 1100 * r / 100, `${e.time - d.time}`); assert.strictEqual(e.notes, 72);
    if (r === 100) { const off = await apart(page); assert(Math.abs(off) < 25, `${off} ms out of step`); }
    await T.tapEl('#stopBack'); await sleep(60); assert.strictEqual((await T.state()).time, 9000, 'the place PLAY was pressed is kept');
  });
run('with SV a note goes where the finger goes too, through changes of the speed', { kept: { sv: true, speed: 8 } }, async c => {
  const { page, T } = c; await play(c, 5000); const { G } = await T.state(), X = G.left + 200, Y = G.top + 60; await T.down(1, X, Y); await T.move(1, X, Y + 17); await sleep(60);
  const y = t => page.evaluate(t => { const w = window.__app.work, s = w.playChart.scroll, v = w.cur.open.view; return v.lineY - (s.positionAt(t) - s.positionAt(w.playTime)) * v.lineY / (11485 / 8); }, t);
  const y0 = await y(7000); let to = Y + 17; for (const by of [150, 150, 100, -300]) { await T.glide(1, X, to, X, to + by, 8); to += by; await sleep(150); const now = await y(7000); assert(Math.abs(now - y0 - (to - Y - 17)) < .2, `${now - y0} px of ${to - Y - 17}`); }
  await T.up(1); await again(page); await sleep(400); await T.tapEl('#stopHere');
});
run('a swipe glides in silence, then the song goes on; a touch stops the glide', {}, async c => {
  const { page, T } = c; await play(c, 9000); const { G } = await T.state(), X = G.left + 200, Y = G.top + 300;
  const fling = async dy => { await T.down(1, X, Y); for (let i = 1; i <= 6; i++) await T.move(1, X, Y + dy * i / 6), await sleep(8); await T.up(1); };
  await fling(-180); const a = await look(page); assert(a.scrubbing && a.gliding, JSON.stringify(a)); await again(page); const b = await look(page); assert(b.time < a.time - 150, `${b.time - a.time}`); assert.strictEqual(b.starts, a.starts + 1); await sleep(500); const off = await apart(page); assert(Math.abs(off) < 25, `${off} ms out of step`);
  await fling(-180); await sleep(50); await T.down(2, X, Y); await sleep(40); const d = await look(page); await sleep(200); const e = await look(page); assert(e.scrubbing && !e.gliding); assert.strictEqual(e.time, d.time); await T.up(2); await again(page);
  await sleep(300); await fling(-180); await sleep(40); await T.tapEl('#stopHere'); const g = await look(page); assert.strictEqual(g.playing, false); assert.strictEqual((await T.state()).time, g.time, 'stopped in the glide: the picture stays'); await sleep(500); assert.strictEqual((await T.state()).time, g.time); assert.strictEqual(g.notes, 72);
});
run('the picture waits for the sound after a drag as after PLAY', { kept: { wait: 400 } }, async c => {
  const { page, T } = c; await play(c, 5000); await sleep(300); const { G } = await T.state(), X = G.left + 200, Y = G.top + 200; await T.down(1, X, Y); await T.glide(1, X, Y, X, Y + 100); await sleep(150); assert.strictEqual(await page.locator('#status').innerText(), ''); const a = await look(page); await T.up(1); await sleep(200);
  assert.strictEqual(await page.locator('#status').innerText(), '대기'); assert.strictEqual((await look(page)).time, a.time); await sleep(600); assert((await look(page)).time > a.time + 100); assert.strictEqual(await page.locator('#status').innerText(), '');
});
run('buttons, strip and the other thumb while a finger drags', {}, async c => {
  const { page, T } = c; await play(c, 9000); const { G } = await T.state(), X = G.left + 80, Y = G.top + 200, s = await page.locator('#strip').boundingBox();
  const tap = async sel => { const b = await page.locator(sel).boundingBox(); await T.down(2, b.x + b.width / 2, b.y + b.height / 2); await sleep(30); await T.up(2); await sleep(60); };
  await T.down(1, X, Y); await T.glide(1, X, Y, X, Y + 60); await sleep(120); const a = await look(page), { ppb } = await T.state();
  await tap('#rateLess'); const b = await look(page); assert(b.scrubbing); assert.strictEqual(b.time, a.time); assert(Math.abs((await T.state()).ppb - ppb / .95) < 1e-6);
  await tap('#sv'); await tap('#tick'); await tap('#sv'); assert.strictEqual((await look(page)).time, a.time);
  await T.down(2, s.x + 200, s.y + 20); await sleep(40); const j = await look(page); assert.notStrictEqual(j.time, a.time); await T.move(1, X, Y + 160); await sleep(40); assert.strictEqual((await look(page)).time, j.time, 'the strip has the song'); await T.up(2); await sleep(60); assert.strictEqual((await look(page)).scrubbing, false);
  await T.move(1, X, Y + 130); await sleep(40); assert((await look(page)).scrubbing, 'and the finger may drag again'); await sleep(120);
  await tap('#stopHere'); const e = await look(page); assert.strictEqual(e.playing, false); await T.move(1, X, Y + 20); await sleep(60); assert.strictEqual((await T.state()).time, e.time, 'its rest means nothing in EDIT'); await T.up(1); await sleep(60); assert.strictEqual((await look(page)).notes, 72);
});
run('the finger that closes the sound panel drags nothing', {}, async c => {
  const { page, T } = c; await play(c, 9000); const { G } = await T.state(), X = G.left + 200, Y = G.top + G.lineY; await page.locator('#work [data-sound]').tap(); await sleep(100); await T.down(1, X, Y); await T.glide(1, X, Y, X, Y - 120); assert.strictEqual((await look(page)).scrubbing, false); await T.up(1); await sleep(450); await T.down(1, X, Y); await T.glide(1, X, Y, X, Y - 120); assert((await look(page)).scrubbing); await sleep(120); await T.up(1);
});
run('two thumbs in turn, the second down before the first lifts: no song under a thumb that holds, no jump, and in step after it', {}, async c => {
  const { page, T } = c; await play(c, 9000); const { G } = await T.state(), A = G.left + 60, B = G.left + 300, Y = G.top + 150;
  for (let n = 0; n < 3; n++) {
    await T.down(1, A, Y); for (let i = 1; i <= 6; i++) { await T.move(1, A, Y + 30 * i); if (i === 4) await T.down(2, B, Y); await sleep(8); } await T.up(1); await sleep(30); await T.glide(2, B, Y, B, Y + 60, 6); await sleep(40);
    const a = await look(page); await sleep(500); const b = await look(page); assert(b.scrubbing && !b.gliding, 'it is held'); assert.strictEqual(b.time, a.time); assert.strictEqual(b.starts, a.starts); await T.up(2); await again(page); await sleep(350); const off = await apart(page); assert(Math.abs(off) < 25, `${off} ms out of step`);
  }
});
run('a swipe up from the very bottom of the chart, where a thick thumb touches the button below', {}, async c => {
  const { page, T } = c; await play(c, 9000); const { G } = await T.state(), b = await page.locator('#rateLess').boundingBox(), X = b.x + b.width / 2, Y = G.top + G.H - 3; const fat = (type, y) => c.cdp.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x: X, y, id: 1, radiusX: 20, radiusY: 20 }] });
  await fat('touchStart', Y); for (let i = 1; i <= 10; i++) { await fat('touchMove', Y - 12 * i); await sleep(12); } await sleep(120); assert((await look(page)).scrubbing); assert.strictEqual(await page.evaluate(() => window.__app.work.rate), 100); await fat('touchEnd'); await again(page); await T.tapEl('#rateLess'); assert.strictEqual(await page.evaluate(() => window.__app.work.rate), 95);
});
await pool(jobs, 3);
await browser.close(); await closeCore(); finish();
