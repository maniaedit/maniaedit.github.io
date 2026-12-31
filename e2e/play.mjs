// PLAY beside EDIT: the same places, the same picture, the wait for the sound, the volumes. Usage: node e2e/play.mjs [part of a name]
import path from 'node:path';
import { writeFileSync } from 'node:fs';
import { clickWav, closeCore, core, packed, TMP } from './fixtures.mjs';
import { assert, chromium, finish, open, openChart, openFile, pool, sleep, test } from './lib.mjs';

const browser = await chromium.launch();
const { zip, fixtures: f } = await core();
const SIZES = [[384, 722, 3.75], [320, 568, 2]];

// red lines that do not meet the grid, one of them for a moment only, SV, long notes, 7K, 10K and 4K; and a chart nobody may edit
const timing = ['1000,400,4,2,0,60,1,0', '4100,333.333333333333,4,2,0,60,1,0', '5000,-50,4,2,0,60,0,0', '6200,3,4,2,0,60,1,0', '6206,500,3,2,0,60,1,0', '9000,-200,4,2,0,60,0,0'];
const notes = keys => Array.from({ length: 90 }, (_, i) => { const t = 1000 + i * 100, x = Math.floor(((i * 3) % keys + .5) * 512 / keys); return i % 9 ? `${x},192,${t},1,0,0:0:0:0:` : `${x},192,${t},128,0,${t + 250}:0:0:0:0:`; });
const one = o => f.utf8(f.sampleOsu({ timing, audio: 'song.mp3', ...o }));
const song = packed(clickWav(Array.from({ length: 20 }, (_, i) => 1000 + i * 500), 14), 'mp3');
const make = (name, files) => { const to = path.join(TMP, name); writeFileSync(to, zip.writeZip(null, new Map(), files)); return { path: to }; };
const bpm = make('bpm.osz', [
  ...[[7, '7K'], [10, '10K'], [4, '4K']].map(([keys, difficulty]) => ({ name: `${keys}.osu`, data: one({ keys, difficulty, objects: notes(keys) }) })),
  { name: 'v.osu', data: one({ difficulty: 'Fraction', version: 128, objects: ['36,192,1000.5,1,0,0:0:0:0:', ...notes(7).slice(1)] }) },
  { name: 'song.mp3', data: new Uint8Array(song) },
]);
const mute = make('mute.osz', [{ name: 'a.osu', data: one({ objects: notes(7) }) }]);

/** Counts what the page does with sound: every source that starts, and everything that goes to the phone. */
const spy = () => {
  window.__starts = []; const p = AudioScheduledSourceNode.prototype, s = AudioBufferSourceNode.prototype, start = s.start;
  s.start = function (when, from) { window.__starts.push([this.buffer.duration, when, from]); return start.call(this, when, from); }; void p;
  const n = AudioNode.prototype, connect = n.connect;
  n.connect = function (to, ...a) {
    window.__ctx = this.context;
    if (to === this.context.destination) { window.__tap ??= new AnalyserNode(this.context, { fftSize: 32768 }); connect.call(this, window.__tap); }
    return connect.call(this, to, ...a);
  };
  window.__loudest = async ms => { const d = new Float32Array(32768); let top = 0; const until = performance.now() + ms; while (performance.now() < until) { window.__tap.getFloatTimeDomainData(d); for (const v of d) top = Math.max(top, Math.abs(v)); await new Promise(r => setTimeout(r, 200)); } return top; };
};
const jobs = [];
const run = (name, opts, fn) => jobs.push(() => test(name, async () => {
  const c = await open(browser, opts); await c.page.addInitScript(spy); if (opts.kept) await c.page.addInitScript(k => localStorage.setItem('chart7-file-trial', JSON.stringify(k)), opts.kept); await c.page.reload();
  await fn(c); assert.deepStrictEqual(c.errors, [], 'console errors'); assert.deepStrictEqual(c.requests, [], 'network requests'); await c.context.close();
}));
const start = async (c, file, nth = 0) => { await openFile(c.page, file.path); await openChart(c.page, nth); await sleep(80); };
const play = async c => { await c.T.tapEl('#play'); await c.page.waitForSelector('#work.play'); };
const setZoom = (page, ppb) => page.evaluate(ppb => { const w = window.__app.work; w.cur.open.view.ppb = ppb; w.invalidate(); }, ppb);
const boxes = page => page.evaluate(() => Object.fromEntries(['#work', '#work > .bar', '#where', '#where b', '#where span', '#strip', '#stage', '#cv', '#badges', '#lock', '#mute', '#work .speaker'].map(s => [s, document.querySelector(s)]).concat([...document.querySelectorAll('#work footer')].filter(e => e.offsetParent).flatMap(e => [['footer', e], ...[...e.children].map((r, i) => [`footer row ${i}`, r])]))
  .map(([s, e]) => { const r = e?.getBoundingClientRect(); return [s, r && [r.left, r.top, r.right, r.bottom].join(' ')]; })));
/** Pixels of two screenshots that differ, but for the boxes given in CSS px; and the box around them. */
const compare = (page, a, b, dpr, not) => page.evaluate(async ([a, b, dpr, not]) => {
  const px = await Promise.all([a, b].map(async s => { const i = await createImageBitmap(await (await fetch(`data:image/png;base64,${s}`)).blob()), c = new OffscreenCanvas(i.width, i.height).getContext('2d'); c.drawImage(i, 0, 0); return c.getImageData(0, 0, i.width, i.height); }));
  let n = 0; const box = [1e9, 1e9, 0, 0], [A, B] = px; for (let i = 0; i < A.data.length; i += 4) {
    if (A.data[i] === B.data[i] && A.data[i + 1] === B.data[i + 1] && A.data[i + 2] === B.data[i + 2]) continue;
    const x = (i / 4 % A.width) / dpr, y = Math.floor(i / 4 / A.width) / dpr; if (not.some(r => x >= r[0] - 1 && x < r[2] + 1 && y >= r[1] - 1 && y < r[3] + 1)) continue;
    n++; box[0] = Math.min(box[0], x); box[1] = Math.min(box[1], y); box[2] = Math.max(box[2], x); box[3] = Math.max(box[3], y); }
  return { n, box, size: [A.width, A.height, B.width, B.height] };
}, [a.toString('base64'), b.toString('base64'), dpr, not]);

for (const [width, height, dpr] of SIZES) {
  run(`EDIT and PLAY have what they share in the same place, SV or not, ${width}x${height}`, { width, height, dpr }, async c => {
    const { page, T } = c;
    for (const [file, nth] of [[bpm, 0], [bpm, 3], [mute, 0]]) {
      await start(c, file, nth); await T.goTo(3000); const edit = await boxes(page), line = (await T.state()).G;
      await play(c); assert.deepStrictEqual(await boxes(page), edit, 'PLAY'); assert.deepStrictEqual((await T.state()).G, line);
      await sleep(420); await T.tapEl('#sv'); await sleep(60); assert.deepStrictEqual(await boxes(page), edit, 'the other scroll'); await T.tapEl('#sv');
      await T.tapEl('#stopHere'); assert.deepStrictEqual(await boxes(page), edit, 'EDIT again');
      await sleep(420); await page.locator('#workBack').tap(); await sleep(420); await page.locator('#listBack').tap(); await sleep(420);
    }
  });
  run(`the first picture of PLAY is that of EDIT, to the pixel, ${width}x${height}`, { width, height, dpr, kept: { offset: 800, wait: 800 } }, async c => {
    const { page, T } = c, sum = [];
    // a note on the line; BPM changes on the screen; a line off every grid; another key count; a chart nobody may edit
    for (const [nth, places] of [[0, [[176, 1000], [176, 4100], [44, 5000], [600, 6200], [97, 6700]]], [1, [[176, 4000]]], [2, [[120, 6000]]], [3, [[176, 4000]]]]) {
      await start(c, bpm, nth);
      for (const [ppb, time] of places) {
        await setZoom(page, ppb); await T.goTo(time); await sleep(1050); const a = await page.screenshot();
        const not = await page.evaluate(() => [...document.querySelectorAll('#work footer, #workBack, #workExport, #work [data-report], #status')].map(e => { const r = e.getBoundingClientRect(); return [r.left, r.top, r.right, r.bottom]; }).filter(r => r[2] > r[0]));
        await play(c); const b = await page.screenshot(), still = await page.evaluate(() => { const w = window.__app.work; return w.player.still; });
        const d = await compare(page, a, b, dpr, not); sum.push(d.n); assert.strictEqual(d.n, 0, `${ppb} px per beat at ${time} of chart ${nth}: ${JSON.stringify(d)}`); assert.strictEqual(still, true, 'looked at in time');
        await sleep(420); await T.tapEl('#stopBack'); await sleep(420);
      }
      await page.locator('#workBack').tap(); await sleep(420); await page.locator('#listBack').tap(); await sleep(420);
    }
  });
}
run('without a wait too, the very first picture of PLAY is that of EDIT, and STOP HERE leaves the last one', {}, async c => {
  const { page, T } = c; await start(c, bpm);
  await page.evaluate(() => { const w = window.__app.work, draw = w.frame.bind(w), look = () => { const g = w.paint.ctx, d = g.getImageData(0, 0, w.paint.canvas.width, w.paint.canvas.height).data; let h = 0; for (let i = 0; i < d.length; i += 4) h = (h * 31 + d[i] * 65536 + d[i + 1] * 256 + d[i + 2]) | 0; return h; };
    window.__first = null; w.frame = t => { draw(t); if (w.player && window.__first === null) window.__first = look(); }; window.__look = look; });
  for (const time of [1000, 4100, 5000]) {
    await T.goTo(time); const edit = await page.evaluate(() => { window.__first = null; return window.__look(); }); await play(c); assert.strictEqual(await page.evaluate(() => window.__first), edit, `at ${time}`);
    await sleep(700); const [last, after] = await page.evaluate(() => { const w = window.__app.work; const last = w.playTime; w.stop('here'); return [last, w.cur.open.view.view]; }); assert.strictEqual(after, last); assert(last > time + 500);
    await sleep(400); assert.strictEqual((await T.state()).time, last, 'and it stays'); await T.tapAt(1, last + 700); await T.tapAt(1, last + 700); await T.settle(); await sleep(100);
    // PLAY goes on from that very picture
    await page.evaluate(() => { window.__first = null; }); const rest = await page.evaluate(() => { const w = window.__app.work; w.frame(performance.now()); return window.__look(); }); await play(c); assert.strictEqual(await page.evaluate(() => window.__first), rest); await sleep(420); await T.tapEl('#stopBack'); assert.strictEqual((await T.state()).time, last); await sleep(420);
  }
});

/** Every frame of a while: audio clock, picture, whether it stands still. */
const watch = (page, ms) => page.evaluate(async ms => { const w = window.__app.work, all = [], until = performance.now() + ms; while (performance.now() < until) { await new Promise(requestAnimationFrame); if (w.player) all.push([window.__ctx.currentTime * 1000, w.playTime, performance.now()]); } return all; }, ms);
const wanted = (frames, due, from, wait, what) => {
  const go = frames.find(x => x[1] > from + 3), late = go[0] - due - wait - (go[1] - from), first = go[0] - due;
  assert(first > wait - 15 && first < wait + 55, `${what}: stands still for ${first} ms of ${wait}`); assert(frames.filter(x => x[0] < due + wait - 25).every(x => x[1] <= from + 3), `${what}: moved too early`);
  const off = frames.filter(x => x[0] > due + wait + 200).map(x => (x[0] - due - wait) - (x[1] - from)).sort((a, b) => a - b); assert(off.length > 10); const mid = off[off.length >> 1]; void late;
  assert(Math.abs(mid) < 25, `${what}: ${mid} ms out of step`); return [Math.round(first), Math.round(mid * 10) / 10];
};
for (const wait of [0, 215, 800])
  run(`the picture stands still for ${wait} ms after PLAY and after a jump, then keeps step with the sound`, { kept: { offset: wait, wait } }, async c => {
    const { page, T } = c, out = []; await start(c, bpm); await T.goTo(3000); await sleep(1100); await page.evaluate(() => { window.__starts = []; });
    await T.tapEl('#play'); let frames = await watch(page, 1800); const at = await page.evaluate(() => { const [, when, from] = window.__starts.find(s => s[0] > 1); return [when * 1000, from * 1000]; });
    out.push(wanted(frames, at[0], at[1], wait, 'PLAY'));
    const b = await page.locator('#strip').boundingBox(); await page.evaluate(() => { window.__starts = []; }); await T.down(5, b.x + 100, b.y + 20); await sleep(300);
    if (wait) { const status = page.locator('#status'); assert.strictEqual(await status.innerText(), '', 'a finger on the strip is no wait'); }
    await T.move(5, b.x + 160, b.y + 20); await sleep(60); await T.up(5); frames = await watch(page, 1800); const jump = await page.evaluate(() => { const [, when, from] = window.__starts.find(s => s[0] > 1); return [when * 1000, from * 1000]; });
    out.push(wanted(frames, jump[0], jump[1], wait, 'jump')); console.log(`       wait ${wait}: [stood still, out of step] ms ${JSON.stringify(out)}`);
  });
run('while it waits it says so, in a place of its own; STOP in that time is where it began', { kept: { wait: 800 } }, async c => {
  const { page, T } = c; await start(c, bpm); await T.goTo(3000); await sleep(1100); await play(c); assert.strictEqual(await page.locator('#status').innerText(), '대기'); await sleep(440); await T.tapEl('#stopHere');
  assert.strictEqual((await T.state()).time, 3000); assert(!await page.locator('#status').isVisible()); await sleep(420); await play(c); await sleep(1300); assert.strictEqual(await page.locator('#status').innerText(), '');
});
run('SV on and off while playing: time and sound go on, SPEED counts only with it, and it is kept', {}, async c => {
  const { page, T, context } = c; await start(c, bpm); await T.goTo(3000); await sleep(1100); await page.evaluate(() => { window.__starts = []; }); await play(c); await T.playing();
  const at = () => page.evaluate(() => [window.__app.work.playTime - window.__ctx.currentTime * 1000, window.__starts.filter(s => s[0] > 1).length, document.querySelector('#faster').disabled]);
  const [before, n, off] = await at(); assert.deepStrictEqual([n, off], [1, true]); await T.tapEl('#faster'); assert.match(await page.locator('#speed').innerText(), /^8\.0/);
  for (const on of [true, false, true]) { await T.tapEl('#sv'); await sleep(120); const [now, n, off] = await at(); assert(Math.abs(now - before) < 40, `${now - before} ms`); assert.deepStrictEqual([n, off], [1, !on]); }
  await T.tapEl('#faster'); assert.match(await page.locator('#speed').innerText(), /^8\.1/);
  const other = await open(browser, { context }); await start(other, bpm); await other.T.tapEl('#play'); await other.page.waitForSelector('#work.play'); assert(await other.page.locator('#sv.on').count()); assert.match(await other.page.locator('#speed').innerText(), /^8\.1/); await other.page.close();
});

const level = page => page.evaluate(() => [...document.querySelectorAll('#sound .level strong')].map(e => +e.textContent));
const waitText = page => page.locator('#sound .head strong').innerText();
for (const [width, height, dpr] of SIZES)
  run(`the sound panel on every screen: 48 px, above the line, and the tap that closes it does nothing else, ${width}x${height}`, { width, height, dpr }, async c => {
    const { page, T } = c, isOpen = () => page.evaluate(() => document.querySelector('#sound').classList.contains('on')), icon = s => `${s} [data-sound]`, on = s => page.locator(`${s}.on`).count();
    const look = async s => { await T.tapEl(icon(s)); await sleep(450); assert(await isOpen(), s); const b = await page.evaluate(s => { const r = e => { const b = e.getBoundingClientRect(); return [b.left, b.top, b.width, b.height]; }; return { icon: r(document.querySelector(`${s} [data-sound]`)), panel: r(document.querySelector('#sound .levels')), all: [...document.querySelectorAll('#sound button, #sound .track')].map(e => [e.getAttribute('aria-label') || e.className, ...r(e)]) }; }, s);
      assert(b.icon[2] >= 48 && b.icon[3] >= 48, `${s} icon ${b.icon}`); assert.strictEqual(b.all.length, 6); for (const [name, x, y, w, h] of b.all) assert(h >= 48 && w >= 48 && x >= 0 && x + w <= width && y >= 0 && y + h <= height, `${name} ${x} ${w}x${h}`);
      if (s === '#work') assert(b.panel[1] >= b.icon[1] + 44 && b.panel[1] + b.panel[3] < height); else assert(b.panel[1] >= 0 && b.panel[1] + b.panel[3] <= b.icon[1], 'above the buttons, near the thumbs'); return b; };
    await look('#home'); await T.tapEl('#home .fb[data-report]'); await sleep(200); assert(!await isOpen()); assert(await on('#home'), 'the button under the tap was not pressed'); await sleep(420);
    await openFile(page, bpm.path); await sleep(420); await look('#list'); await T.tap(width / 2, 90); await sleep(200); assert(!await isOpen()); assert(await on('#list'), 'nor the row under the shade'); await sleep(420);
    await look('#list'); await T.tapEl('#listExport'); await sleep(200); assert(!await isOpen()); assert(!await on('#sheet'), 'nor the main button'); await sleep(420);
    for (const [to, s] of [['#listExport', '#sheet'], ['#charts .gear', '#setup'], ['#toInfo', '#info'], ['#toMake', '#make']]) { await page.locator(to).first().tap(); await sleep(420); await look(s); await T.tap(width / 2, 30); await sleep(420); assert(!await isOpen() && await on(s), s); await page.locator(s === '#sheet' ? '#sheetClose' : `${s}Back`).tap(); await sleep(420); }
    await T.tapEl(icon('#list')); await sleep(420); await T.tapEl(icon('#list')); assert(!await isOpen(), 'the button closes it too'); await sleep(420); await openChart(page); await T.goTo(3000); const before = await T.notes();
    for (const mode of ['edit', 'play']) {
      const p = await look('#work'), { G } = await T.state(); assert(p.panel[1] >= G.top - .5 && p.panel[1] + p.panel[3] < G.top + G.lineY - 24, `the panel ends at ${p.panel[1] + p.panel[3]}, the line is at ${G.top + G.lineY}`);
      const x = G.left + 3.5 * G.laneW, y = G.top + G.lineY + 30; await sleep(420); await T.tap(x, y, 40); await sleep(100); await T.tap(x, y, 40); await sleep(420); assert(!await isOpen()); assert.deepStrictEqual(await T.notes(), before, 'nor does the second tap of a double tap');
      if (mode === 'edit') { await T.tap(x, y); await sleep(60); assert.strictEqual((await T.notes()).length, before.length + 1, 'the next one is a tap again'); await T.tapEl('#undo'); await T.tapEl(icon('#work')); await sleep(420); await play(c); assert(await isOpen(), 'PLAY can be tried while the panel is open'); await sleep(420); await T.tapEl(icon('#work')); await sleep(420); }
    }
    await T.tapEl('#stopHere');
  });
run('sliders go along with the finger, up and down is not meant, and everything is there after a reload', {}, async c => {
  const { page, T, context } = c; await start(c, bpm); await T.tapEl('#work [data-sound]'); await sleep(420); const track = n => page.locator('#sound .track').nth(n).boundingBox();
  let b = await track(0); await T.tap(b.x + 40, b.y + 24); assert.deepStrictEqual(await level(page), [100, 100, 100], 'a touch alone'); await T.drag(b.x + 100, b.y + 24, b.x + 100 - b.width * .4 - 6, b.y + 24); const [m] = await level(page); assert(Math.abs(m - 60) <= 1, `Master ${m}`);
  b = await track(1); await T.drag(b.x + 120, b.y + 24, b.x + 126, b.y + 120); assert.strictEqual((await level(page))[1], 100, 'a swipe up or down'); await T.drag(b.x + b.width, b.y + 24, b.x - 30, b.y + 40); assert.strictEqual((await level(page))[1], 0);
  b = await track(3); await T.drag(b.x + 20, b.y + 24, b.x + 20 + b.width / 2 + 6, b.y + 24); assert(Math.abs(parseInt(await waitText(page)) - 400) <= 5); const w = parseInt(await waitText(page)); await T.tapEl('#sound .line button:last-child'); await T.tapEl('#sound .line button:last-child'); await T.tapEl('#sound .line button:first-child'); assert.strictEqual(await waitText(page), `${w + 5} ms`);
  const kept = await level(page); await page.close(); const d = await open(browser, { context }); assert.deepStrictEqual(await level(d.page), kept); assert.strictEqual(await waitText(d.page), `${w + 5} ms`); assert.deepStrictEqual(await d.page.locator('#home [data-sound]').getAttribute('data-sound'), 'loud');
});
for (const [offset, want] of [[215, 215], [137, 137], [-120, 0]])
  run(`an OFFSET of ${offset} kept from before is a wait of ${want}`, { kept: { ppb: 200, offset } }, async c => { assert.strictEqual(await waitText(c.page), `${want} ms`); assert.deepStrictEqual(await level(c.page), [100, 100, 100]); });

// a song as loud as a file can be, and a tick on every 100 ms of it
const loud = clickWav([], 14); for (let i = 44; i + 1 < loud.length; i += 2) loud.writeInt16LE(Math.round(32700 * Math.sin((i - 44) / 2 / 44100 * 2 * Math.PI * 300)), i);
const loudSet = make('loud.osz', [{ name: 'a.osu', data: one({ objects: notes(7) }) }, { name: 'song.mp3', data: new Uint8Array(loud) }]);
run('the volumes really count, at once while playing; nothing clips; 0 is silence', {}, async c => {
  const { page, T } = c; await start(c, loudSet); await sleep(300); await T.goTo(1000); await play(c); const set = v => page.evaluate(v => { const p = window.__app.sound; for (const [k, n] of Object.entries(v)) p.setVolume(k, n); }, v), out = {};
  const heard = async (name, v) => { await set(v); await sleep(850); out[name] = await page.evaluate(() => window.__loudest(500)); };
  await heard('song and ticks at 100', {}); await heard('song alone', { effect: 0 }); await heard('song 50', { music: 50 }); await heard('song 50, master 50', { master: 50 }); await heard('ticks alone', { master: 100, music: 0, effect: 100 }); await heard('nothing', { effect: 0 }); await heard('master 0', { master: 0, music: 100, effect: 100 });
  console.log(`       loudest sample: ${JSON.stringify(Object.fromEntries(Object.entries(out).map(([k, v]) => [k, +v.toFixed(5)])))}`); const near = (k, v, d = .02) => assert(Math.abs(out[k] - v) < d, `${k}: ${out[k]}`);
  assert(out['song and ticks at 100'] > .75 && out['song and ticks at 100'] < 1); near('song alone', .7); near('song 50', .35); near('song 50, master 50', .175); assert(out['ticks alone'] > .3 && out['ticks alone'] <= .56);
  for (const k of ['nothing', 'master 0']) assert(out[k] <= .0002001, `${k}: ${out[k]}`); assert.strictEqual(await page.evaluate(() => window.__audio.peak()), 0, 'but for the tone that keeps the phone awake, exactly nothing');
  assert.strictEqual((await T.state()).mode, 'play');
});

const hide = (page, hidden) => page.evaluate(h => { Object.defineProperty(document, 'hidden', { configurable: true, get: () => h }); document.dispatchEvent(new Event('visibilitychange')); }, hidden);
run('the output is kept awake while a chart is open and let go when it is closed or out of sight; a cold start is waited for', {}, async c => {
  const { page, T } = c, ctx = () => page.evaluate(() => [window.__ctx?.state ?? 'none', !!window.__audio.tone20]); assert.deepStrictEqual(await ctx(), ['none', false]);
  await start(c, bpm); await sleep(900); assert.deepStrictEqual(await ctx(), ['running', true]); const quiet = await page.evaluate(() => window.__loudest(500)); assert(quiet > .0001 && quiet <= .0002001, `${quiet}`); assert(20 * Math.log10(quiet) < -72.25, 'Chrome does not call the page audible');
  await play(c); await sleep(1300); let a = await page.evaluate(() => window.__log.audio); assert(a.awakeMs > 1000 && a.coldMs === 0 && a.later > 0, JSON.stringify(a)); await T.tapEl('#stopBack'); await sleep(420);
  await hide(page, true); await sleep(200); assert.deepStrictEqual(await ctx(), ['suspended', false]); await hide(page, false); await sleep(250); assert.deepStrictEqual(await ctx(), ['running', true], 'awake again before anything is pressed');
  await hide(page, true); await sleep(200); await page.evaluate(() => { const r = AudioContext.prototype.resume; AudioContext.prototype.resume = function () { return window.__asleep ? new Promise(() => {}) : r.call(this); }; window.__asleep = true; }); await hide(page, false); await sleep(100); await page.evaluate(() => { window.__asleep = false; }); const t = Date.now(); await play(c); const ms = Date.now() - t;
  a = await page.evaluate(() => window.__log.audio); assert(a.awakeMs === 0 && a.coldMs >= 150 && a.coldMs <= 1250, JSON.stringify(a)); assert(ms < 2000); await sleep(420); await T.tapEl('#stopBack'); await sleep(420);
  await page.locator('#work [data-report]').tap(); const r = await page.locator('#reportText').inputValue(); assert.match(r, /output ASLEEP at PLAY · settled in \d+ ms/); assert.match(r, /latency \d+ later (\d+|-) buffer \d+ ms/); assert.match(r, /wait 0 ms · volume 100 100 100 · SV off/); await page.locator('#reportClose').tap(); await sleep(420);
  await page.locator('#workBack').tap(); await sleep(420); assert.deepStrictEqual(await ctx(), ['suspended', false]); await openChart(page); await sleep(200); assert.deepStrictEqual(await ctx(), ['running', true]);
});
run('PLAY on both scrolls with 4K and 10K, without a sound, and to the end of the song', {}, async c => {
  const { page, T } = c; for (const [file, nth] of [[bpm, 1], [bpm, 2], [mute, 0]]) {
    await start(c, file, nth); await play(c); await sleep(700); await T.tapEl('#sv'); await sleep(500); assert((await T.state()).time > 1900); const s = await page.locator('#strip').boundingBox(); await T.tap(s.x + 384 - 34, s.y + 20); await T.ended(); assert.strictEqual((await T.settle()).line, 1000); await sleep(420); await page.locator('#workBack').tap(); await sleep(420); await page.locator('#listBack').tap(); await sleep(420); }
});
/** What each lane shows on the line: the sum of a pixel just above its middle, in the middle of the lane. */
const onLine = page => page.evaluate(() => { const w = window.__app.work, { ctx, dpr, W } = w.paint, v = w.cur.open.view; return Array.from({ length: v.lanes }, (_, l) => { const [r, g, b] = ctx.getImageData(Math.round((l + .5) * W / v.lanes * dpr), Math.round((v.lineY - 4) * dpr), 1, 1).data; return r + g + b; }); });
// chords on the line: on a whole ms, and written a ms before a line that lies between two
const chords = make('chords.osz', [{ name: 'a.osu', data: one({ objects: [3000, 4433].flatMap(t => [1, 3, 5].map(l => `${Math.floor((l + .5) * 512 / 7)},192,${t},1,0,0:0:0:0:`)) }) }, { name: 'song.mp3', data: new Uint8Array(song) }]);
for (const wait of [0, 800])
  run(`a chord on the start line stays there until its sound is heard, SV or not, wait ${wait}`, { dpr: 2, kept: { wait } }, async c => {
    const { page, T } = c; await start(c, chords); await sleep(1100);
    for (const sv of [false, true]) for (const time of [3000, 4433]) {
      if (await page.evaluate(() => document.querySelector('#sv').classList.contains('on')) !== sv) { await play(c); await sleep(420); await T.tapEl('#sv'); await T.tapEl('#stopBack'); await sleep(420); }
      await T.goTo(time); const seen = await onLine(page); assert.deepStrictEqual(seen.map(s => s > 300), [0, 1, 0, 1, 0, 1, 0].map(Boolean), 'EDIT');
      await page.evaluate(() => { const w = window.__app.work, draw = w.__draw ??= w.frame.bind(w); window.__frames = []; w.frame = t => { draw(t); if (w.player) { const { ctx, dpr, W } = w.paint, v = w.cur.open.view; window.__frames.push([w.player.still, [1, 3, 5].map(l => { const [r, g, b] = ctx.getImageData(Math.round((l + .5) * W / v.lanes * dpr), Math.round((v.lineY - 4) * dpr), 1, 1).data; return r + g + b; })]); } }; });
      await play(c); await sleep(wait + 420); const frames = await page.evaluate(() => { const w = window.__app.work; w.frame = w.__draw; return window.__frames; }); await T.tapEl('#stopBack'); await sleep(420);
      const still = frames.filter(x => x[0]); assert(still.length > (wait ? 10 : 0), `${still.length} pictures while it stood still`); assert(still.every(x => x[1].every(s => s > 300)), `SV ${sv} at ${time}: ${JSON.stringify(still.find(x => x[1].some(s => s <= 300)))}`); assert(frames.some(x => !x[0]), 'it went on');
    }
  });

for (const [width, height, dpr] of SIZES)
  run(`fingers that close the sound panel write nothing, together or one after the other, ${width}x${height}`, { width, height, dpr }, async c => {
    const { page, T } = c; await start(c, bpm); const before = await T.notes(), g = await T.goTo(5000), L = g.G.top + g.G.lineY, { line } = g.s; const open = async () => { await sleep(450); await T.tapEl('#work .speaker'); await sleep(450); };
    const same = async what => { await T.settle(); await sleep(60); assert.deepStrictEqual(await T.notes(), before, what); assert(!await page.evaluate(() => window.__app.sound.open), what); assert.strictEqual((await T.state()).line, line, `${what}: scrolled`); };
    const two = async (a0, b0, a1, b1, gap, what) => { await open(); await T.down(1, a0[0], L + a0[1]); await sleep(gap); await T.down(2, b0[0], L + b0[1]); for (let i = 1; i <= 8; i++) { await T.moveAll([[1, a0[0] + (a1[0] - a0[0]) * i / 8, L + a0[1] + (a1[1] - a0[1]) * i / 8], [2, b0[0] + (b1[0] - b0[0]) * i / 8, L + b0[1] + (b1[1] - b0[1]) * i / 8]]); await sleep(12); } await T.up(1); await T.up(2); await same(`${what}, ${gap} ms`); };
    for (const gap of [0, 40, 600]) { // 600: the first finger rests, the second one comes after the guard is over
      await two([120, 0], [260, 10], [70, -5], [310, 14], gap, 'sideways'); await two([110, 40], [250, 0], [95, 60], [270, -8], gap, 'diagonal'); await two([110, 50], [250, 0], [110, 60], [250, -25], gap, 'up and down'); }
    for (const gap of [30, 60, 150, 300]) { await open(); await T.down(1, 80, L + 5); await sleep(Math.min(gap, 50)); if (gap > 50) { await T.up(1); await sleep(gap - 50); } await T.down(2, 300, L + 5); await sleep(40); if (gap <= 50) await T.up(1); await T.up(2); await same(`two thumbs, ${gap} ms`); }
    // and then everything is as before
    await sleep(450); const { ppb } = await T.state(); await T.pinch([120, L - 60], [250, L - 60], [70, L - 60], [300, L - 60]); await T.settle(); assert((await T.state()).ppb > ppb * 1.2); assert.deepStrictEqual(await T.notes(), before); await T.tapAt(5, (await T.settle()).line); assert.notDeepStrictEqual(await T.notes(), before);
  });

/** The phone's report about its delay, made up: a function of the ms since the audio clock runs. */
const report = (page, fn) => page.addInitScript(`{ const from = new WeakMap(); Object.defineProperty(AudioContext.prototype, 'outputLatency', { get() { if (this.state !== 'running') return 0; if (!from.has(this)) from.set(this, performance.now()); return (${fn})(performance.now() - from.get(this)) / 1000; } }); }`);
run('a phone that reports no latency is not waited for, and PLAY pressed again in a cold start does not call it off', {}, async c => {
  const { page, T } = c; await report(page, '() => 0'); await page.reload(); await openFile(page, bpm.path); await openChart(page); await play(c); let a = await page.evaluate(() => window.__log.audio); assert(a.awakeMs < 700 && a.coldMs < 400, JSON.stringify(a)); console.log(`       reports 0: ${JSON.stringify(a)}`); await sleep(420); await T.tapEl('#stopBack'); await page.close();
  const d = await open(browser, { context: c.context }); await report(d.page, 'ms => Math.min(300, ms * .4)'); await d.page.reload(); await openFile(d.page, bpm.path); await openChart(d.page); await d.T.tapEl('#play'); await sleep(450); assert.strictEqual((await d.T.state()).starting, true, 'still waiting'); assert.strictEqual(await d.page.locator('#play').innerText(), '대기'); await d.T.tapEl('#play');
  await d.page.waitForSelector('#work.play', { timeout: 1500 }); a = await d.page.evaluate(() => window.__log.audio); console.log(`       climbs: ${JSON.stringify(a)}`); assert.deepStrictEqual(d.errors, []);
});

// a song that is one level all the time: what comes out is the curve of the volume itself
const flat = clickWav([], 14); for (let i = 44; i + 1 < flat.length; i += 2) flat.writeInt16LE(32700, i);
const flatSet = make('flat.osz', [{ name: 'a.osu', data: one({ objects: notes(7) }) }, { name: 'song.mp3', data: new Uint8Array(flat) }]);
run('a volume that is moved goes smoothly, without a spike of a single sample', { kept: { tick: false } }, async c => {
  const { page } = c; await start(c, flatSet); await sleep(1100); await play(c); await sleep(300);
  const out = await page.evaluate(async () => {
    const a = window.__audio, { ctx } = a, code = 'registerProcessor("rec", class extends AudioWorkletProcessor { process(i) { if (i[0][0]) this.port.postMessage(i[0][0].slice()); return true; } })';
    await ctx.audioWorklet.addModule('data:text/javascript,' + encodeURIComponent(code)); const rec = new AudioWorkletNode(ctx, 'rec', { numberOfOutputs: 1 }), got = []; rec.port.onmessage = e => got.push(e.data); a.out.master.connect(rec); rec.connect(ctx.destination); await new Promise(r => setTimeout(r, 100));
    for (let sweep = 0; sweep < 6; sweep++) for (let i = 0; i <= 40; i++) { window.__app.sound.setVolume('music', Math.round(Math.abs(20 - i) * 5)); await new Promise(r => setTimeout(r, 16)); }
    await new Promise(r => setTimeout(r, 200)); let step = 0, spikes = 0, last = NaN, before = NaN, low = 1; for (const b of got) for (const v of b) { step = Math.max(step, Math.abs(v - last) || 0); if (Math.abs(last - before) > .003 && Math.abs(v - last) > .003 && (last - before) * (v - last) < 0) spikes++; before = last; last = v; low = Math.min(low, v); } return { step, spikes, low, samples: got.length * 128 };
  });
  console.log(`       ${JSON.stringify(out)}`); assert(out.samples > 100000 && out.low < .02, 'it was moved'); assert.strictEqual(out.spikes, 0); assert(out.step < .003, `a step of ${out.step}`);
});
await pool(jobs, 3);
await browser.close(); await closeCore(); finish();
