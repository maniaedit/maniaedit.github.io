// PLAY at other rates: the scroll is as fast as at 1.00x, sound and ticks are on the notes, and no place is lost. Usage: node e2e/play-rate.mjs [part of a name]
import path from 'node:path';
import { writeFileSync } from 'node:fs';
import { clickWav, closeCore, core, packed, TMP } from './fixtures.mjs';
import { assert, chromium, finish, open, openChart, openFile, pool, sleep, test } from './lib.mjs';

const browser = await chromium.launch();
const { zip, fixtures: f } = await core();
const timing = ['1000,400,4,2,0,60,1,0'], x = lane => Math.floor((lane + .5) * 512 / 7), beats = Array.from({ length: 72 }, (_, i) => 1000 + i * 250);
const one = o => f.utf8(f.sampleOsu({ timing, audio: 'song.mp3', ...o }));
const make = (name, files) => { const to = path.join(TMP, name), bytes = zip.writeZip(null, new Map(), files); writeFileSync(to, bytes); return { path: to, bytes }; };
const set = make('rates.osz', [
  { name: 'a.osu', data: one({ difficulty: 'Every 250 ms', objects: beats.map((t, i) => `${x(i * 3 % 7)},192,${t},1,0,0:0:0:0:`) }) },
  { name: 'b.osu', data: one({ difficulty: 'One lane', objects: [4000, 8000, 12000].map(t => `${x(3)},192,${t},1,0,0:0:0:0:`) }) },
  { name: 'c.osu', data: one({ difficulty: 'Long notes, SV', timing: [...timing, '5000,-50,4,2,0,60,0,0', '6000,300,4,2,0,60,1,0'], objects: beats.map((t, i) => i % 5 ? `${x(i * 3 % 7)},192,${t},1,0,0:0:0:0:` : `${x(i * 3 % 7)},192,${t},128,0,${t + 600}:0:0:0:0:`) }) },
  { name: 'song.mp3', data: new Uint8Array(packed(clickWav(beats, 19), 'mp3')) },
]);
const mute = make('mute.osz', [{ name: 'a.osu', data: one({ objects: beats.map(t => `${x(3)},192,${t},1,0,0:0:0:0:`) }) }]);

const jobs = [];
const run = (name, opts, fn) => jobs.push(() => test(name, async () => {
  const c = await open(browser, { dpr: 2, ...opts }); if (opts.kept) { await c.page.addInitScript(k => localStorage.getItem('chart7-file-trial') ?? localStorage.setItem('chart7-file-trial', JSON.stringify(k)), opts.kept); await c.page.reload(); }
  await fn(c); assert.deepStrictEqual(c.errors, [], 'console errors'); assert.deepStrictEqual(c.requests, [], 'network requests'); await c.context.close();
}));
const start = async (c, nth = 0, file = set) => { await openFile(c.page, file.path); await openChart(c.page, nth); await sleep(80); };
const play = async c => { await c.T.tapEl('#play'); await c.page.waitForSelector('#work.play'); };
const rate = page => page.evaluate(() => window.__app.work.rate), shown = page => page.locator('#rate').innerText();
/** The button with the rate beside PLAY, if it is there, and what is written on PLAY. */
const inEdit = page => page.evaluate(() => ['rateEdit', 'play'].map(id => { const e = document.getElementById(id); return e.offsetParent ? e.textContent : null; }));
/** The rate without the buttons, in EDIT or while playing. */
const setRate = (page, r) => page.evaluate(r => window.__app.work.setRate(r), r);
const at = (page, time) => page.evaluate(t => { const w = window.__app.work; w.cur.open.view.rest(t); w.invalidate(); }, time);

/** Follows the one note of a lane down the screen: real ms and its middle in px, both of every picture; and how long the lane is lit after it. */
const follow = (page, lane, ms) => page.evaluate(async ([lane, ms]) => {
  const w = window.__app.work, draw = w.frame.bind(w), all = [], lit = []; let base = null;
  w.frame = t => { draw(t); if (!w.player) return; const { ctx, dpr, W } = w.paint, { lineY, lanes } = w.cur.open.view, h = Math.round((lineY - 24) * dpr), d = ctx.getImageData(Math.round((lane + .5) * W / lanes * dpr), 0, 1, h).data;
    let from = -1, best = null; for (let y = 0; y <= h; y++) { const on = y < h && d[y * 4] > 180 && d[y * 4 + 1] > 150; if (on && from < 0) from = y; if (!on && from >= 0) { if (y - from > 10 * dpr && from > 0 && y < h) best = (from + y) / 2 / dpr; from = -1; } }
    if (best !== null && !w.player.still) all.push([t, best]); const e = ctx.getImageData(Math.round((lane * W / lanes + 2) * dpr), Math.round((lineY - 22) * dpr), 1, 1).data, v = e[0] + e[1] + e[2]; base ??= v; lit.push([t, v - base]); };
  await new Promise(r => setTimeout(r, ms)); delete w.frame; return { all, lit };
}, [lane, ms]);
const slope = p => { const n = p.length, mx = p.reduce((s, q) => s + q[0], 0) / n, my = p.reduce((s, q) => s + q[1], 0) / n; return p.reduce((s, q) => s + (q[0] - mx) * (q[1] - my), 0) / p.reduce((s, q) => s + (q[0] - mx) ** 2, 0) * 1000; };
for (const sv of [false, true])
  run(`as many px in a real second at every rate, measured on the screen, SV ${sv ? 'on' : 'off'}`, { kept: { sv, ppb: 176, speed: 8, tick: false } }, async c => {
    const { page, T } = c, out = {}, light = {}; await start(c, 1); await sleep(1000); const { lineY } = (await T.state()).G;
    const want = sv ? lineY / (11485 / 8) * 1000 : 176 / 400 * 1000;
    for (const r of [25, 50, 100, 150, 200]) {
      await setRate(page, r); await at(page, 4000 - (lineY + 20) / want * 1000 * r / 100); await play(c); const { all: both, lit } = await follow(page, 3, 2200), next = both.findIndex((p, i) => i && p[1] < both[i - 1][1]), all = next < 0 ? both : both.slice(0, next); await T.tapEl('#stopBack'); await sleep(420);
      assert(all.length > 25 && all.at(-1)[1] - all[0][1] > 250, `${r}: ${all.length} pictures`); out[r] = slope(all);
      if (sv) { let run = [], most = []; for (const l of lit) { if (l[1] > 12) run.push(l[0]); else run = []; if (run.length > most.length) most = run; } light[r] = Math.round(most.at(-1) - most[0]); /* bar lines pass by there too */ }
    }
    console.log(`       px per real second, expected ${want.toFixed(1)}: ${JSON.stringify(out, (_, v) => typeof v === 'number' ? +v.toFixed(2) : v)}${sv ? `; lane lit for ms ${JSON.stringify(light)}` : ''}`);
    for (const [r, v] of Object.entries(out)) { assert(Math.abs(v / out[100] - 1) < .01, `${r}: ${v}, at 1.00x ${out[100]}`); assert(Math.abs(v / want - 1) < .01, `${r}: ${v} of ${want}`); }
    if (sv) for (const v of Object.values(light)) assert(v > 70 && v < 150, `lit for ${v} ms`);
  });

const compare = (page, a, b, dpr, not) => page.evaluate(async ([a, b, dpr, not]) => {
  const [A, B] = await Promise.all([a, b].map(async s => { const i = await createImageBitmap(await (await fetch(`data:image/png;base64,${s}`)).blob()), c = new OffscreenCanvas(i.width, i.height).getContext('2d'); c.drawImage(i, 0, 0); return c.getImageData(0, 0, i.width, i.height); }));
  let n = 0; for (let i = 0; i < A.data.length; i += 4) { if (A.data[i] === B.data[i] && A.data[i + 1] === B.data[i + 1] && A.data[i + 2] === B.data[i + 2]) continue; const x = (i / 4 % A.width) / dpr, y = Math.floor(i / 4 / A.width) / dpr; if (!not.some(r => x >= r[0] - 1 && x < r[2] + 1 && y >= r[1] - 1 && y < r[3] + 1)) n++; }
  return n;
}, [a.toString('base64'), b.toString('base64'), dpr, not]);
for (const [width, height, dpr] of [[384, 722, 3.75], [320, 568, 2]])
  run(`at every rate the first picture of PLAY is that of EDIT, and STOP HERE leaves the last one, ${width}x${height}`, { width, height, dpr, kept: { wait: 800 } }, async c => {
    const { page, T } = c; await start(c, 2);
    for (const [r, ppb, time] of [[25, 176, 4000], [50, 44, 5000], [75, 176, 5750], [150, 97, 6000], [200, 44, 5000], [200, 300, 4000]]) {
      await setRate(page, 100); await page.evaluate(ppb => { window.__app.work.cur.open.view.ppb = ppb; }, ppb); await setRate(page, r); await T.goTo(time); await sleep(1050); const edit = await page.screenshot();
      assert.deepStrictEqual(await inEdit(page), [`${(r / 100).toFixed(2)}x`, 'PLAY']); assert(Math.abs((await T.state()).ppb - ppb * 100 / r) < 1e-9);
      const not = await page.evaluate(() => [...document.querySelectorAll('#work footer, #workBack, #workExport, #work [data-report], #status')].map(e => { const r = e.getBoundingClientRect(); return [r.left, r.top, r.right, r.bottom]; }).filter(r => r[2] > r[0]));
      await play(c); const first = await page.screenshot(); assert(await page.evaluate(() => window.__app.work.player.still), 'looked at in time'); assert.strictEqual(await compare(page, edit, first, dpr, not), 0, `${r} at ${time}`);
      await sleep(1500); // the picture at the moment of the stop, and right after it
      const [n, last, line] = await page.evaluate(() => { const w = window.__app.work, g = w.paint.ctx, px = () => g.getImageData(0, 0, w.paint.canvas.width, Math.floor(w.cur.open.view.lineY * .57 * w.paint.dpr)).data, a = px(), last = w.playTime; w.stop('here'); const b = px(); let n = 0; for (let i = 0; i < a.length; i += 4) if (Math.abs(a[i] - b[i]) + Math.abs(a[i + 1] - b[i + 1]) + Math.abs(a[i + 2] - b[i + 2]) > 0) n++; return [n, last, w.cur.open.view.view]; });
      assert.strictEqual(line, last); assert(last > time + 50); assert.strictEqual(n, 0, `${r}: ${n} px moved at the stop`); await sleep(450);
    }
  });

run('back at 1.00x the zoom is the old one to the last bit, whatever happened in between, also at its limits', { kept: { ppb: 173.20508075688772 } }, async c => {
  const { page, T } = c; await start(c); let seed = 7; const r = n => (seed = seed * 48271 % 2147483647) % n;
  for (const ppb of [173.20508075688772, 44, 1056]) {
    await page.evaluate(p => { const v = window.__app.work.cur.open.view; v.ppb = p; }, ppb); await play(c); await sleep(420);
    for (let i = 0; i < 60; i++) { await page.evaluate(d => { const w = window.__app.work; w.setRate(w.rate + d); }, (r(2) ? 5 : -5) * (1 + r(9))); if (i % 20 === 0) await sleep(30); }
    await T.tapEl('#rate'); assert.strictEqual(await shown(page), '1.00x'); await T.tapEl('#stopHere'); assert.strictEqual((await T.state()).ppb, ppb); assert.deepStrictEqual(await inEdit(page), [null, 'PLAY']); await sleep(420);
  }
});
run('a pinch at 0.5x sets the zoom of 0.5x; what is kept is the zoom of 1.00x, and no rate', {}, async c => {
  const { page, T, context } = c; await start(c); await setRate(page, 50); const g = await T.goTo(6000); assert.strictEqual(g.s.ppb, 352); await T.pinch([120, g.G.top + 180], [250, g.G.top + 220], [90, g.G.top + 130], [280, g.G.top + 270]); await T.settle();
  const s = await T.state(); assert(s.ppb > 450 && Math.abs(s.ppb - s.base * 2) < 1e-9, `${s.ppb} ${s.base}`); await play(c); await sleep(420); assert.strictEqual((await T.state()).ppb, s.ppb); await T.tapEl('#rate'); await sleep(300); await T.tapEl('#stopBack'); assert.strictEqual((await T.state()).ppb, s.base); await sleep(420);
  const kept = await page.evaluate(() => JSON.parse(localStorage.getItem('chart7-file-trial'))); assert.strictEqual(kept.ppb, s.base); assert(!('rate' in kept)); await setRate(page, 50); await page.close();
  const d = await open(browser, { context }); await start(d); assert.deepStrictEqual([await rate(d.page), (await d.T.state()).ppb, ...await inEdit(d.page)], [100, s.base, null, 'PLAY']); assert.deepStrictEqual(d.errors, []);
});

/** Records what goes out behind the volumes, on the frames of the audio clock; and the clock of the playback. */
const record = page => page.evaluate(async () => {
  const a = window.__audio, { ctx } = a, code = 'registerProcessor("rec", class extends AudioWorkletProcessor { n = 0; process([i]) { this.port.postMessage([currentFrame - this.n, this.n, i[0]?.slice()]); this.n += 128; return true; } })';
  await ctx.audioWorklet.addModule('data:text/javascript,' + encodeURIComponent(code)); const rec = new AudioWorkletNode(ctx, 'rec', { channelCount: 1, channelCountMode: 'explicit', channelInterpretation: 'discrete' }), got = window.__got = []; rec.port.onmessage = e => got.push(e.data); a.out.master.connect(rec); rec.connect(ctx.destination);
});
/** Where sounds begin, in seconds of the audio clock: louder than 0.1 after `quiet` ms below it. */
const onsets = (page, from, quiet) => page.evaluate(([from, quiet]) => {
  const hz = window.__audio.ctx.sampleRate, x = new Float32Array(Math.max(...window.__got.map(g => g[0] + g[1])) + 256), got = window.__got.slice(); got.forEach(([, n, v], i) => { const o = got.slice(Math.max(0, i - 10), i + 11).map(g => g[0]).sort((a, b) => a - b); if (v) x.set(v, n + o[o.length >> 1]); });
  const out = []; let last = -Infinity; for (let i = Math.round(from * hz); i < x.length; i++) if (Math.abs(x[i]) > .1) { if (i - last > quiet / 1000 * hz) out.push(i / hz); last = i; } return out;
}, [from, quiet]);
/** Every note that was due by now, in seconds of the audio clock, by the clock of the song. */
const due = page => page.evaluate(() => { const { player, cur } = window.__app.work, { clock } = player, now = window.__audio.ctx.currentTime; return { now, due: player.due, notes: cur.open.chart.notes.sorted.map(n => n.time).filter(t => t >= player.since).map(t => clock.audioTimeOf(t)).filter(t => t < now - .2) }; });
const match = (heard, d, most, what) => { const on = heard.filter(t => t < d.now - .2), err = on.map((t, i) => (t - d.notes[i]) * 1000); assert.strictEqual(on.length, d.notes.length, `${what}: heard ${on.length} of ${d.notes.length}: ${err.map(e => e.toFixed(1))}`); const worst = Math.max(...err.map(Math.abs)); assert(worst < most, `${what}: ${err.map(e => e.toFixed(2))}`); return +worst.toFixed(2); };
for (const what of ['song', 'ticks'])
  run(`the ${what} on the notes at every rate, in what really goes out`, { kept: { tick: what === 'ticks', music: what === 'song' ? 100 : 0, effect: 100 } }, async c => {
    const { page, T } = c, out = {}; await start(c); await sleep(1000); await record(page);
    for (const r of [25, 50, 75, 100, 125, 150, 200]) { await setRate(page, r); await T.goTo(4000); await play(c); await sleep(r < 60 ? 4500 : 2600); const d = await due(page), heard = await onsets(page, d.due - .02, 90); await T.tapEl('#stopBack'); await sleep(450);
      assert(Math.abs(d.notes[1] - d.notes[0] - 25 / r) < 1e-9 && d.notes.length >= 4, `${r}: ${d.notes.length} notes`); out[r] = match(heard, d, what === 'ticks' ? .1 : 6, `${r}`); }
    console.log(`       furthest from its note, ms: ${JSON.stringify(out)}`);
  });
for (const wait of [0, 300])
  run(`a change of the rate while playing: nothing twice, nothing lost, the picture stays with the sound, wait ${wait}`, { kept: { wait, tick: true, music: 0 } }, async c => {
    const { page, T } = c; await start(c); await sleep(1000); await record(page); await T.goTo(3000);
    await page.evaluate(() => { const w = window.__app.work, draw = w.frame.bind(w); window.__seen = []; w.frame = t => { draw(t); if (w.player) window.__seen.push([t, w.playTime, w.cur.open.view.rate, w.player.clock.viewTime(window.__audio.ctx.currentTime)]); }; });
    await play(c); await sleep(wait ? 130 : 500); for (const [r, ms] of [[50, 700], [55, 60], [60, 40], [200, 800], [100, 500], [25, 900], [75, 130], [175, 900], [95, 700]]) { await setRate(page, r); await sleep(ms); }
    const d = await due(page), heard = await onsets(page, d.due - .02, 50), seen = await page.evaluate(() => window.__seen); await T.tapEl('#stopBack'); const worst = match(heard, d, 2, 'ticks');
    let jump = 0, back = 0, off = 0; seen.forEach(([t, s, r, clock], i) => { off = Math.max(off, Math.abs(s - clock)); if (!i) return; const [t0, s0, r0] = seen[i - 1], real = t - t0; if (real > 60) return; back = Math.min(back, s - s0); jump = Math.max(jump, s - s0 - real * Math.max(r, r0) / 100); });
    console.log(`       ${d.notes.length} ticks, furthest ${worst} ms; the picture is never ahead of its rate by more than ${jump.toFixed(1)} ms`); assert.strictEqual(back, 0); assert(jump < 45, `a jump of ${jump} ms`); assert.deepStrictEqual([...new Set(seen.map(s => s[2]))].filter(r => ![100, 50, 55, 60, 200, 25, 75, 175, 95].includes(r)), []);
  });
run('the song stays in its place through a change of the rate, and a hold on −', { kept: { tick: false } }, async c => {
  const { page, T } = c; await start(c); await sleep(1000); await record(page); await T.goTo(3000); await play(c); await sleep(900); const b = await page.locator('#rateLess').boundingBox(); await T.tap(b.x + b.width / 2, b.y + 22, 1000); await sleep(900); await T.tapEl('#rate'); await sleep(1500);
  const d = await due(page), heard = await onsets(page, d.due - .02, 90), worst = match(heard, d, 40, 'song'); console.log(`       ${d.notes.length} clicks, furthest ${worst} ms`); await T.tapEl('#stopHere');
});

for (const wait of [0, 215, 800])
  run(`the picture stands still for ${wait} ms at every rate, then keeps step with the sound`, { kept: { wait } }, async c => {
    const { page, T } = c, out = {}; await start(c); await sleep(1000);
    for (const r of [25, 50, 100, 150, 200]) {
      await setRate(page, r); await T.goTo(3000); await T.tapEl('#play'); const seen = await page.evaluate(async ms => { const w = window.__app.work, all = [], until = performance.now() + ms; while (performance.now() < until) { await new Promise(requestAnimationFrame); if (w.player) all.push([window.__audio.ctx.currentTime * 1000, w.playTime, w.player.due * 1000]); } return all; }, wait + 1300); await T.tapEl('#stopBack'); await sleep(420);
      const go = seen.findIndex(s => s[1] > 3003), from = seen[go][2], first = seen[go][0] - from, off = seen.filter(s => s[0] > from + wait + 200).map(s => s[0] - from - wait - (s[1] - 2998) * 100 / r).sort((a, b) => a - b), mid = off[off.length >> 1]; out[r] = [Math.round(first), +mid.toFixed(1)];
      assert(first > wait - 15 && first < wait + 60, `${r}: stands for ${first}`); assert(seen.filter(s => s[0] < from + wait - 25).every(s => s[1] === 3000), `${r}: too early`); assert(Math.abs(mid) < 25, `${r}: ${mid} ms out of step`);
    }
    console.log(`       [moves after, out of step] real ms: ${JSON.stringify(out)}`);
  });

for (const [width, height, dpr] of [[384, 722, 3.75], [360, 740, 2], [320, 568, 2]])
  run(`the buttons of the rate: steps, hold, limits, back to 1.00x, places, ${width}x${height}`, { width, height, dpr }, async c => {
    const { page, T } = c; await start(c); await T.goTo(3000); const least = width < 360 ? 36 : 44;
    const rows = () => page.evaluate(() => ['#work > .bar', '#strip', '#cv', '#stage'].map(s => document.querySelector(s)).concat([...document.querySelectorAll('#work footer .row')].filter(e => e.offsetParent)).map(e => { const r = e.getBoundingClientRect(); return [r.left, r.top, r.right, r.bottom].join(' '); }));
    const edit = await rows(); await play(c); await sleep(420); const place = () => page.evaluate(() => Object.fromEntries([...document.querySelectorAll('.row.set button')].filter(e => e.offsetParent).map(e => { const r = e.getBoundingClientRect(); return [e.id, [r.left, r.top, r.right, r.bottom]]; })));
    const plain = await place(); await T.tapEl('#sv'); const sv = await place(); assert.deepStrictEqual(Object.keys(plain), ['tick', 'sv', 'rateLess', 'rate', 'rateMore']); assert.deepStrictEqual(Object.keys(sv), ['tick', 'sv', 'slower', 'faster', 'rateLess', 'rate', 'rateMore']);
    for (const p of [plain, sv]) for (const [id, [l, t, r, b]] of Object.entries(p)) assert(r - l >= least - .01 && b - t >= 44 && l >= 0 && r <= width, `${id} is ${r - l} wide`);
    for (const id of ['tick', 'sv', 'rate', 'rateMore']) assert.deepStrictEqual(sv[id], plain[id], `${id} moves for SV`); assert(plain.rateLess[0] < sv.rateLess[0] && plain.rateLess[2] === sv.rateLess[2]);
    // the name SPEED is wider than what lies between its two buttons: it has to keep off their signs
    const room = await page.evaluate(() => { const $ = id => document.getElementById(id), text = e => { const r = document.createRange(); r.selectNodeContents(e); return r.getBoundingClientRect(); }, first = $('speed').firstChild, was = first.data; first.data = '40.0'; const ink = id => $(id).querySelector('path').getBoundingClientRect(), all = [...$('speed').childNodes].map(text), out = [$('rate').getBoundingClientRect().width - text($('rate')).width, Math.min(...all.map(t => t.left)) - ink('slower').right, ink('faster').left - Math.max(...all.map(t => t.right))]; first.data = was; return out; }); assert(room[0] >= 2 && room[1] >= 5 && room[2] >= 5, `room beside the values ${room}`);
    for (const r of [100, 75, 200]) { await setRate(page, r); assert.deepStrictEqual(await rows(), edit, 'nothing moves'); } await T.tapEl('#sv'); assert.deepStrictEqual(await rows(), edit); await T.tapEl('#rate'); assert.strictEqual(await shown(page), '1.00x');
    await T.tapEl('#rateLess'); await T.tapEl('#rateLess'); assert.strictEqual(await shown(page), '0.90x'); await T.tapEl('#rateMore'); assert.strictEqual(await shown(page), '0.95x');
    const m = (sv.rateLess[0] + sv.rateLess[2]) / 2, y = plain.rateLess[1] + 22, p = (plain.rateMore[0] + plain.rateMore[2]) / 2;
    await T.down(3, m, y); await sleep(1100); await T.up(3); const held = await rate(page); assert(held <= 70 && held >= 50, `held down to ${held}`); await sleep(400); assert.strictEqual(await rate(page), held, 'over when let go');
    await T.down(3, m, y); await sleep(700); await T.cdp.send('Input.dispatchTouchEvent', { type: 'touchCancel', touchPoints: [] }); T.pts.clear(); const cancelled = await rate(page); assert(cancelled < held); await sleep(400); assert.strictEqual(await rate(page), cancelled, 'over when the phone takes the finger away');
    await T.tap(m, y, 2600); assert.strictEqual(await rate(page), 25); await T.tapEl('#rateLess'); assert.strictEqual(await rate(page), 25); await T.tapEl('#rate'); assert.strictEqual(await rate(page), 100); await T.tap(p, y, 3200); assert.strictEqual(await rate(page), 200); await T.tapEl('#rate');
    // left while the finger is down: by the other thumb, and by the phone
    for (const leave of [() => T.tapEl('#stopBack'), () => page.evaluate(() => { const d = document; Object.defineProperty(d, 'hidden', { configurable: true, get: () => true }); d.dispatchEvent(new Event('visibilitychange')); })]) {
      await T.down(3, m, y); await sleep(600); await leave(); assert.strictEqual((await T.state()).mode, 'edit'); const left = await rate(page); await sleep(400); assert.strictEqual(await rate(page), left, 'over in EDIT'); assert.deepStrictEqual(await inEdit(page), [`${(left / 100).toFixed(2)}x`, 'PLAY']); await T.up(3); await sleep(420);
      await page.evaluate(() => { Object.defineProperty(document, 'hidden', { configurable: true, get: () => false }); document.dispatchEvent(new Event('visibilitychange')); }); await T.goTo(3000); await play(c); await sleep(420); await T.tapEl('#rateMore'); assert.strictEqual(await rate(page), left + 5, 'and the button works again'); await T.tapEl('#rate');
    }
  });
for (const width of [320, 360, 384, 412])
  run(`where − is with SV, it is without: no thumb that learned it meets SPEED there, width ${width}`, { width }, async c => {
    const { page, T } = c; await start(c); await T.goTo(3000); await play(c); await sleep(420);
    const sign = () => page.evaluate(() => { const r = document.createRange(); r.selectNodeContents(document.getElementById('rateLess')); const b = r.getBoundingClientRect(); return [(b.left + b.right) / 2, (b.top + b.bottom) / 2]; });
    const plain = await sign(); await T.tap(...plain); assert.strictEqual(await rate(page), 95); await T.tapEl('#sv'); const sv = await sign(); assert(Math.abs(sv[0] - plain[0]) < 1.5 && Math.abs(sv[1] - plain[1]) < 1, `${plain} ${sv}`);
    await T.tap(...plain); assert.strictEqual(await rate(page), 90); assert.match(await page.locator('#speed').innerText(), /^8\.0/);
  });
run('the value: 1.00x and back again, when the finger lifts on it', { kept: { tick: false } }, async c => {
  const { page, T } = c; await start(c); await T.goTo(3000); await play(c); await sleep(420); const v = await page.locator('#rate').boundingBox(), x = v.x + v.width / 2, y = v.y + 22, status = () => page.locator('#status').innerText();
  await T.tap(x, y); assert.strictEqual(await rate(page), 100, 'nothing to go back to yet'); assert.strictEqual(await status(), '');
  for (let i = 0; i < 10; i++) { await T.tapEl('#rateLess'); } await sleep(60); assert.deepStrictEqual([await rate(page), await status()], [50, '0.50x']);
  await T.down(1, x, y); await sleep(50); assert.strictEqual(await rate(page), 50, 'not before it lifts'); await T.move(1, x - 50, y); await T.up(1); assert.strictEqual(await rate(page), 50, 'slid off: nothing');
  for (const r of [100, 50, 100, 50]) { await T.tap(x, y); assert.strictEqual(await rate(page), r); }
  await T.tapEl('#rateMore'); await T.tap(x, y); await T.tap(x, y); assert.strictEqual(await rate(page), 55); const s = await page.locator('#strip').boundingBox(); await T.down(1, s.x + 120, s.y + 20); await T.move(1, s.x + 130, s.y + 20); await T.down(2, x, y); await sleep(20); T.pts.delete(2); await T.send('touchEnd', [[2, { x, y }]]); await sleep(30); assert.strictEqual(await rate(page), 100, 'while the other thumb holds the strip'); await T.up(1);
});
run('in EDIT the rate has a button of its own beside PLAY, and a tap there is the way back to 1.00x', {}, async c => {
  const { page, T } = c; await start(c); await T.goTo(3000); await T.tapAt(1, 3100); await sleep(450); const box = () => page.evaluate(() => ['undo', 'redo', 'play', 'rateEdit'].map(id => { const r = document.getElementById(id).getBoundingClientRect(); return [r.left, r.right].map(v => Math.round(v * 100) / 100); }));
  const before = await box(), notes = await T.notes(), { ppb } = await T.state(); await setRate(page, 50); const then = await box(); assert.deepStrictEqual(then.slice(0, 2), before.slice(0, 2), 'UNDO and REDO stay'); assert.deepStrictEqual([then[3][0], then[2][1]], before[2], 'both in the place of PLAY'); assert(then[3][1] - then[3][0] >= 48 && then[2][1] - then[2][0] >= 60);
  // not under a long note that is being dragged
  const g = await T.geo(); await T.down(1, g.x(4), g.y(3200) + 5); await sleep(320); await T.glide(1, g.x(4), g.y(3200) + 5, g.x(4), g.y(3200) - 120); const b = await page.locator('#rateEdit').boundingBox(), x = b.x + b.width / 2, y = b.y + 22; await T.down(2, x, y); await sleep(20); T.pts.delete(2); await T.send('touchEnd', [[2, { x, y }]]); await sleep(40); assert.strictEqual(await rate(page), 50); await T.up(1); await T.tapEl('#undo'); assert.deepStrictEqual(await T.notes(), notes);
  await T.tap(x, y); await T.tap(x, y); await sleep(100); const s = await T.state(); assert.deepStrictEqual([s.mode, s.starting, s.rate, s.ppb], ['edit', false, 100, ppb], 'a double tap does not press PLAY, which is there now'); assert.deepStrictEqual(await box().then(b => b.slice(0, 3)), before.slice(0, 3)); await sleep(450); await T.tap(x, y); await page.waitForSelector('#work.play'); await sleep(420); await T.tapEl('#rate'); assert.strictEqual(await rate(page), 50, 'and PLAY brings it back');
});
run('a thumb that taps fast on + and − does not stop the song with the edge below, nor press what EDIT has there', { kept: { tick: false } }, async c => {
  const { page, T } = c; await start(c); await T.goTo(3000); await play(c); await sleep(420); const l = await page.locator('#rateLess').boundingBox(), r = await page.locator('#rateMore').boundingBox(), stop = await page.locator('#stopHere').boundingBox(), x = l.x + l.width - 20, mode = async () => (await T.state()).mode;
  await T.tap(x, l.y + 22); await T.tap(x, stop.y + 5); assert.strictEqual(await mode(), 'play', 'the edge'); await T.tap(x, stop.y + 14); assert.strictEqual(await mode(), 'edit', 'the button'); await sleep(450);
  await play(c); await sleep(420); await T.tap(x, l.y + 22); await sleep(560); await T.tap(x, stop.y + 5); assert.strictEqual(await mode(), 'edit', 'later the edge counts'); await sleep(450);
  const div = (await T.state()).div, end = await page.evaluate(() => window.__app.work.cur.open.endTime); await setRate(page, 50); await at(page, end - 500); await play(c); await sleep(420); for (let i = 0; i < 18; i++) { await T.tap(r.x + r.width / 2, r.y + 22); await sleep(150); } assert.deepStrictEqual([await mode(), (await T.state()).div], ['edit', div]); await sleep(450); await T.tap(r.x + r.width / 2, r.y + 22); assert.strictEqual((await T.state()).div, 16, 'after a rest it counts');
});
run('no tick is lost when the page stands still for 400 ms, or after TICK off and on', { kept: { tick: true, music: 0 } }, async c => {
  const { page, T } = c; await start(c); await sleep(1000); await record(page); await T.goTo(3000); await setRate(page, 75); await play(c); for (let i = 0; i < 4; i++) { await sleep(300); await page.evaluate(() => { const t = performance.now(); while (performance.now() - t < 400); }); } await sleep(300);
  let d = await due(page), heard = await onsets(page, d.due - .02, 50); const worst = match(heard, d, 2, 'ticks');
  const off = await page.evaluate(() => { const b = document.getElementById('tick'), tap = id => { for (const t of ['pointerdown', 'pointerup']) b.dispatchEvent(new PointerEvent(t, { bubbles: true, pointerId: id })); }; tap(70); tap(71); return window.__audio.ctx.currentTime; }); await sleep(1200);
  d = await due(page); heard = await onsets(page, off + .02, 50); const notes = d.notes.filter(t => t > off + .02); assert(notes.length >= 2); match(heard, { ...d, notes }, 2, 'ticks after TICK'); console.log(`       furthest ${worst} ms`);
});
run('a change while a finger holds the strip counts from where it lets go', {}, async c => {
  const { page, T } = c; await start(c); await sleep(1000); await play(c); await sleep(420); const b = await page.locator('#strip').boundingBox(), l = await page.locator('#rateLess').boundingBox(); await T.down(1, b.x + 100, b.y + 20); await T.move(1, b.x + 130, b.y + 20); await sleep(60); const held = (await T.state()).time, { ppb } = await T.state();
  for (let i = 0; i < 10; i++) { await T.down(2, l.x + 30, l.y + 20); await sleep(25); T.pts.delete(2); await T.send('touchEnd', [[2, { x: l.x + 30, y: l.y + 20 }]]); await sleep(25); } assert.strictEqual(await rate(page), 50); const s = await T.state(); assert.deepStrictEqual([s.time, s.ppb], [held, ppb * 2]); await T.up(1);
  const t = await page.evaluate(async () => { const w = window.__app.work, read = () => [window.__audio.ctx.currentTime * 1000, w.playTime]; await new Promise(r => setTimeout(r, 400)); const a = read(); await new Promise(r => setTimeout(r, 1500)); const b = read(); return [(b[1] - a[1]) / (b[0] - a[0]), a[1]]; }); assert(Math.abs(t[0] - .5) < .02, `goes on at ${t[0]}`); assert(t[1] >= held && t[1] < held + 300);
});
run('without a sound too, and the end of the song comes as long after it', { kept: { tick: true } }, async c => {
  const { page, T } = c; await start(c, 0, mute); await setRate(page, 50); await T.goTo(3000); await play(c); const go = () => page.evaluate(async () => { const w = window.__app.work, n = () => [performance.now(), w.playTime]; await new Promise(r => setTimeout(r, 300)); const a = n(); await new Promise(r => setTimeout(r, 1000)); const b = n(); return (b[1] - a[1]) / (b[0] - a[0]); });
  assert(Math.abs(await go() - .5) < .03); await setRate(page, 150); assert(Math.abs(await go() - 1.5) < .08); await T.tapEl('#stopBack'); await sleep(420);
  // no audio clock at all
  await page.evaluate(() => { const r = AudioContext.prototype.resume; AudioContext.prototype.resume = function () { return window.__block ? new Promise(() => {}) : r.call(this); }; window.__block = true; return window.__audio.ctx.suspend(); }); await setRate(page, 50); await play(c); assert(Math.abs(await go() - .5) < .03); await setRate(page, 25); assert(Math.abs(await go() - .25) < .03); await page.evaluate(() => { window.__block = false; return window.__audio.ctx.resume(); }); await sleep(300); assert(Math.abs(await go() - .25) < .03, 'joined in'); await T.tapEl('#stopBack'); await sleep(420);
  for (const r of [25, 200]) { await setRate(page, r); const end = await page.evaluate(() => window.__app.work.cur.open.endTime); await at(page, end - 400 * r / 100); await play(c); const t = Date.now(); await T.ended(); const ms = Date.now() - t; assert(ms > 950 && ms < 1500, `${r}: over after ${ms} ms`); assert.strictEqual((await T.state()).rate, r); await sleep(420); }
});
run('nothing of it is in the file, and the report has the rate', { host: 'saves' }, async c => {
  const { page, T } = c; await start(c); await setRate(page, 75); await T.goTo(3000); await play(c); await sleep(500); await setRate(page, 150); await sleep(300); await setRate(page, 75); await T.tapEl('#stopHere'); await sleep(420);
  await page.locator('#work [data-report]').tap(); assert.match(await page.locator('#reportText').inputValue(), /\nrate 0\.75x · changes 2 · longest \d+ ms\n/); await page.locator('#reportClose').tap(); await sleep(420);
  await page.locator('#workExport').tap(); await page.waitForSelector('#sheet.on'); await sleep(420); await page.locator('#sheetSave').tap(); await page.waitForFunction(() => window.__saved.length > 0); const bytes = await page.evaluate(() => [...window.__saved[0].bytes]); assert(Buffer.from(bytes).equals(Buffer.from(set.bytes)));
});
await pool(jobs, 3);
await browser.close(); await closeCore(); finish();
