// SELECT: holding and dragging over cells, scrolling, copy, paste, mirror, delete. Usage: node e2e/select.mjs [part of a name]
import path from 'node:path';
import { writeFileSync } from 'node:fs';
import { clickWav, closeCore, core, packed, TMP } from './fixtures.mjs';
import { assert, chromium, finish, open, openChart, openFile, openSetup, pool, SHOTS, sleep, test } from './lib.mjs';

const browser = await chromium.launch();
const { zip, fixtures: f } = await core();
// 32 beats of 400 ms from 1000 on, then beats of 300 ms. One measure has a stream, the next one 1/3, long notes and a chord that lies 1 ms off.
const timing = ['1000,400,4,2,0,60,1,0', '13800,300,4,2,0,60,1,0'], stream = [0, 3, 1, 5, 2, 6, 4, 3, 1, 4, 0, 5, 2, 6, 3, 1];
const third = [[0, 2600], [2, 2733], [4, 2866], [1, 3000, 3400], [5, 3800, 4600], [3, 4000]];
const notes = [...stream.map((l, i) => [l, 1000 + i * 100]), ...third, [6, 5400], [0, 5400], [0, 12200], [1, 14100], [6, 20000]];
const objects = (keys, list) => list.filter(([l]) => l < keys).map(([l, t, e]) => `${Math.floor((l + .5) * 512 / keys)},192,${t},${e ? `128,0,${e}:0:0:0:0:` : '1,0,0:0:0:0:'}`);
const chart = (difficulty, o = {}) => ({ name: `${difficulty}.osu`, data: f.utf8(f.sampleOsu({ timing, audio: 'song.mp3', difficulty, keys: 7, ...o, objects: objects(o.keys ?? 7, notes) })) });
const locked = f.utf8(f.sampleOsu({ timing, audio: 'song.mp3', difficulty: 'Locked', version: 128, objects: ['36,192,1000.5,1,0,0:0:0:0:', '109,192,1400,1,0,0:0:0:0:'] }));
const bytes = zip.writeZip(null, new Map(), [chart('A'), chart('B', { keys: 4 }), chart('C', { keys: 10 }), { name: 'D.osu', data: locked }, { name: 'song.mp3', data: new Uint8Array(packed(clickWav([1000], 30), 'mp3')) }]);
const file = path.join(TMP, 'select.osz'); writeFileSync(file, bytes);

const jobs = [];
const run = (name, opts, fn) => jobs.push(() => test(name, async () => {
  const c = await open(browser, { height: 694, dpr: 2, host: 'saves', ...opts }); await openFile(c.page, file); await openChart(c.page, opts.nth ?? 0);
  await fn(c, hand(c)); assert.deepStrictEqual(c.errors, [], 'console errors'); assert.deepStrictEqual(c.requests, [], 'network requests'); await c.context.close();
}));
/** The wait of a hold, and a little more. */
const HOLD = 260;
/** What a person does, counted. */
const hand = ({ page, T }) => {
  const n = { taps: 0, drags: 0 }, tool = async name => { n.taps++; await T.tapEl(name === 'select' ? '#select' : `[data-tool=${name}]`); };
  const look = () => page.evaluate(() => { const w = window.__app.work, v = w.cur.open.view, s = w.cur.gestures.select, c = s.cells, text = l => l.map(n => `${n.col}:${n.time}${n.end === null ? '' : '-' + n.end}`).sort();
    return { on: s.on, cells: c && [c.left, c.right, c.low.time, c.high.time], ghost: s.ghost && [s.ghost.lane, v.grid.placeOf(s.ghost.beat).time], marked: text(s.notes), plan: s.plan && { add: text(s.plan.add), out: text(s.plan.out) }, left: s.left && text(s.left.notes), dragging: s.dragging, can: Object.entries(s.can).filter(e => e[1]).map(e => e[0]).join(' '),
      enabled: [...document.querySelectorAll('#tools button')].filter(b => !b.disabled).map(b => b.dataset.tool).join(' ') }; });
  /** A hold, and from a cell to a cell, both in sight; `hold` leaves the finger there. */
  const drag = async ([a, t0], [b, t1], hold = false) => { n.drags++; const g = await T.geo(); await T.down(1, g.x(a), g.y(t0) + 5); await sleep(HOLD); await T.glide(1, g.x(a), g.y(t0) + 5, g.x(b), g.y(t1) + 5, 10); await sleep(300); if (!hold) { await T.up(1); await sleep(40); } };
  const tap = async (lane, time) => { n.taps++; await T.tapAt(lane, time); };
  /** One finger that moves at once: the chart by so many px. */
  const scroll = async (px, x = 300) => { const { G } = await T.geo(), y = G.top + G.H / 2 - px / 2; await T.drag(x, y, x, y + px, 8, 5); return T.settle(); };
  /** The pink on the strip: from and to in px of the page, and the height; and where a stretch of the song lies there. */
  const strip = span => page.evaluate(span => { const w = window.__app.work, cv = document.getElementById('strip'), k = cv.width / cv.clientWidth, d = cv.getContext('2d').getImageData(0, 0, cv.width, cv.height).data; let x0 = Infinity, x1 = -1, y0 = Infinity, y1 = -1; for (let i = 0; i < d.length; i += 4) if (Math.abs(d[i] - 255) < 3 && Math.abs(d[i + 1] - 102) < 3 && Math.abs(d[i + 2] - 171) < 3) { const p = i / 4, x = p % cv.width, y = Math.floor(p / cv.width); x0 = Math.min(x0, x); x1 = Math.max(x1, x + 1); y0 = Math.min(y0, y); y1 = Math.max(y1, y + 1); } return x1 < 0 ? null : { is: [x0 / k, x1 / k], high: (y1 - y0) / k, want: span && span.map(t => w.strip.xOf(t)) }; }, span);
  /** It is marked there, that stretch and no other, and at least 3 px wide. */
  const marked = async (from, to) => { const m = await strip([from, to]); assert(m, 'marked on the strip'); assert(Math.abs(m.is[0] - m.want[0]) < 1 && Math.abs(m.is[1] - Math.max(m.want[1], m.want[0] + 3)) < 1, JSON.stringify(m)); assert(m.is[1] - m.is[0] > 2.4 && m.high > 20, JSON.stringify(m)); };
  return { n, tool, look, drag, tap, scroll, strip, marked };
};
const pink = (page, box) => page.evaluate(box => { const cv = document.getElementById('cv'), k = cv.width / cv.clientWidth, [x, y, w, h] = (box ?? [0, 0, cv.clientWidth, cv.clientHeight]).map(v => Math.round(v * k)), d = cv.getContext('2d').getImageData(x, y, w, h).data; let n = 0; for (let i = 0; i < d.length; i += 4) if (Math.abs(d[i] - 255) < 3 && Math.abs(d[i + 1] - 102) < 3 && Math.abs(d[i + 2] - 171) < 3) n++; return n; }, box);
const place = (page, ids) => page.evaluate(ids => ids.map(id => { const r = document.querySelector(id).getBoundingClientRect(); return [r.left, r.top, r.width, r.height].map(v => Math.round(v * 100) / 100); }), ids);
const range = (from, to, step) => Array.from({ length: Math.round((to - from) / step) + 1 }, (_, i) => from + i * step);
const exported = async page => { await page.locator('#workExport').tap(); await page.waitForFunction(() => !document.querySelector('#sheetSave').disabled); await page.locator('#sheetSave').tap(); await page.waitForFunction(() => window.__saved.length); const out = zip.openOsz(Uint8Array.from(await page.evaluate(() => Array.from(window.__saved.at(-1).bytes)))); await page.locator('#sheetClose').tap(); await sleep(420); return out.zip.entries.map(e => zip.readEntry(e)); };

for (const [width, height, dpr] of [[384, 694, 2], [360, 640, 2], [320, 568, 2]])
  run(`the buttons at ${width} px: in the place of the snaps, and nothing else moves`, { width, height, dpr }, async ({ page, T }, h) => {
    const all = ['#strip', '#stage', '#undo', '#redo', '#select', '#play'], was = await place(page, all), chips = await place(page, ['#chips']);
    const old = (width - 8 - 16) * 3 / 7; assert(Math.abs(was[5][2] - old) < .1 && Math.abs(was[5][0] + was[5][2] - (width - 4)) < .1, 'PLAY is where it was before SELECT came');
    // UNDO and REDO had two sevenths each: a thumb that knows their middles still hits them
    assert.deepStrictEqual(await page.evaluate(([w, y]) => [4 + w / 2, 10 + w * 1.5].map(x => document.elementFromPoint(x, y).id), [(width - 8 - 12) * 2 / 7, was[5][1] + 20]), ['undo', 'redo']);
    await h.tool('select'); assert.deepStrictEqual(await place(page, all), was); assert.deepStrictEqual(await place(page, ['#tools']), chips); assert(!await page.locator('#chips').isVisible());
    const fits = () => page.evaluate(() => [...document.querySelectorAll('footer.edit button')].filter(b => b.offsetParent).flatMap(b => { const r = document.createRange(); r.selectNodeContents(b); const t = r.getBoundingClientRect(), o = b.getBoundingClientRect(); return o.width < 43.9 || o.height < 43.9 || t.left < o.left + 2 || t.right > o.right - 2 ? [`${b.textContent} ${o.width}x${o.height}`] : []; }));
    assert.deepStrictEqual(await fits(), []); await page.evaluate(() => window.__app.work.setRate(75)); await sleep(50); assert.deepStrictEqual(await fits(), []); assert.deepStrictEqual((await place(page, all)).slice(0, 5), was.slice(0, 5)); await page.evaluate(() => window.__app.work.setRate(100));
    await h.drag([1, 1000], [3, 1300]); await page.screenshot({ path: `${SHOTS}/${width}-select.png` });
    await h.tool('select'); assert(await page.locator('#chips').isVisible()); assert(!await page.locator('#tools').isVisible()); await sleep(50); assert.strictEqual(await pink(page), 0);
    const before = await T.notes(); await T.tapAt(5, 1200); assert.strictEqual((await T.notes()).length, before.length + 1, 'off, a tap writes');
  });
run('a drag selects, live, and marks what begins there; a tap is one cell; nothing is written, and nothing is drawn at rest', {}, async ({ page, T }, h) => {
  const before = await T.notes(); await T.goTo(2600); await h.tool('select'); assert.strictEqual((await h.look()).enabled, '');
  const g = await T.geo(); await T.down(1, g.x(1), g.y(2600) + 5); await sleep(HOLD); assert.deepStrictEqual((await h.look()).cells, [1, 1, 2600, 2600], 'lit when the hold is complete'); for (const [l, t] of [[1, 2800], [3, 3000], [5, 3200], [0, 2500]]) { await T.move(1, g.x(l), g.y(t) + 5); await sleep(40); assert.deepStrictEqual((await h.look()).cells, [Math.min(1, l), Math.max(1, l), Math.min(2600, t), Math.max(2600, t)]); }
  await sleep(400); await T.up(1); await sleep(40); assert.deepStrictEqual((await h.look()).marked, ['0:2600', '1:2500']);
  // a long note is taken by its head: the one that only ends in there is not, the one that ends beyond is
  await T.goTo(3200); await h.drag([0, 3200], [6, 3900]); const s = await h.look(); assert.deepStrictEqual(s.marked, ['5:3800-4600']); assert.strictEqual(s.enabled, 'copy del flip'); assert(await pink(page) > 500);
  await h.tap(2, 3400); assert.deepStrictEqual((await h.look()).cells, [2, 2, 3400, 3400]); assert.deepStrictEqual(await T.notes(), before); assert.strictEqual((await T.settle()).time, 3200);
  await sleep(300); const drawn = () => page.evaluate(async () => { const w = window.__app.work, f = w.frame; let n = 0; w.frame = t => { n++; f.call(w, t); }; await new Promise(r => setTimeout(r, 500)); delete w.frame; return n; });
  assert.strictEqual(await drawn(), 0); await h.drag([0, 3200], [6, 3900]); await h.tool('copy'); await sleep(700); assert.strictEqual(await drawn(), 0, 'nor with a ghost');
});
run('a finger that moves at once scrolls, flings and stops the chart; what is selected and the ghost stay, and the strip shows where', {}, async ({ page, T }, h) => {
  const before = await T.notes(); await T.goTo(5000); await h.tool('select'); assert.strictEqual(await h.strip(), null); await h.drag([0, 5300], [3, 5500]); await h.marked(5250, 5550);
  const far = await h.scroll(300); assert(far.time > 5500, `${far.time}`); let s = await h.look(); assert.deepStrictEqual(s.cells, [0, 3, 5300, 5500]); await h.marked(5250, 5550);
  // a fling goes on by itself, and a touch stops it without a tap
  const { G } = await T.geo(); await T.down(5, 300, G.top + 100); await T.glide(5, 300, G.top + 100, 300, G.top + 320, 6); await T.up(5); const a = (await T.state()).time; await sleep(80); const b = (await T.state()).time; assert(b > a + 100, `${a} ${b}`); await T.tap(300, G.top + 200); const c = (await T.settle()).time; await sleep(200); assert.strictEqual((await T.state()).time, c); assert.deepStrictEqual((await h.look()).cells, [0, 3, 5300, 5500]);
  // COPY from out there: the chart stays, the ghost is behind what was copied, and the strip says so. PASTE too, again and again
  const shown = (await T.state()).time; await h.tool('copy'); s = await h.look(); assert.deepStrictEqual(s.ghost, [0, 5600]); await h.marked(5550, 5850); for (let i = 1; i < 4; i++) { await h.tool('paste'); await sleep(60); assert.deepStrictEqual((await h.look()).ghost, [0, 5600 + i * 300]); await h.marked(5550 + i * 300, 5850 + i * 300); }
  await sleep(300); assert.strictEqual((await T.state()).time, shown); assert.strictEqual((await T.notes()).length, before.length + 3); await h.scroll(-200); await T.pinch([120, 300], [250, 260], [90, 340], [280, 220]); await T.settle(); assert.deepStrictEqual((await h.look()).ghost, [0, 6500]); assert.strictEqual((await T.notes()).length, before.length + 3);
  // one thumb scrolls, the other one presses PASTE: the chart does not move by itself, and goes on under the finger
  await T.goTo(6000); const P = await page.locator('[data-tool=paste]').boundingBox(), y = G.top + 100, n = (await T.notes()).length; await T.down(5, 300, y); await T.glide(5, 300, y, 300, y + 60, 6); await sleep(80); const mid = (await T.state()).time; assert(mid % 100 > 1, `${mid}`); await T.tap(P.x + 20, P.y + 20, 30, 6); await sleep(150);
  assert.strictEqual((await T.state()).time, mid); assert.strictEqual((await T.notes()).length, n + 1); const z = await T.state(); await T.glide(5, 300, y + 60, 300, y + 120, 6); await sleep(80); assert(Math.abs(((await T.state()).time - mid) * z.ppb / z.beat - 60) < 1); await T.up(5); await T.settle(); await T.tapEl('#undo'); await T.settle();
  // UNDO still shows what it changed
  await T.goTo(20000); await T.tapEl('#undo'); assert((await T.settle()).time < 8000); assert.deepStrictEqual((await h.look()).ghost, [0, 6200]); await h.marked(6150, 6450);
  await T.tapEl('#play'); await T.playing(); assert.strictEqual(await h.strip(), null); await T.tapEl('#stopBack'); await sleep(450); await h.marked(6150, 6450); await h.tool('select'); await sleep(60); assert.strictEqual(await h.strip(), null);
});
run('hold: a ring, then one cell, also with something copied; a thumb that rests changes nothing', {}, async ({ page, T }, h) => {
  await T.goTo(2600); await h.tool('select'); await h.drag([0, 2600], [6, 2900]); await h.tool('copy'); const g = await T.geo(), hold = async ms => { await T.down(1, g.x(2), g.y(2733) + 5); await sleep(ms); await T.up(1); await sleep(50); };
  await hold(30); assert.deepStrictEqual((await h.look()).ghost, [0, 2700]); await hold(400); let s = await h.look(); assert.deepStrictEqual([s.ghost, s.cells, s.marked, s.enabled], [null, [2, 2, 2700, 2700], ['2:2733'], 'copy paste del']); await hold(1700); assert.deepStrictEqual((await h.look()).cells, [2, 2, 2700, 2700]);
  await h.tap(0, 3000); const { ghost } = await h.look(); await T.down(1, g.x(5), g.y(2900) + 5); await sleep(400); assert.strictEqual((await h.look()).ghost, null); await sleep(1300); assert.deepStrictEqual((await h.look()).ghost, ghost, 'and it is back before the thumb lifts'); await T.up(1); assert.deepStrictEqual((await h.look()).ghost, ghost);
  // the other thumb presses a button while this one still holds: what is lit counts
  await T.down(1, g.x(4), g.y(2866) + 5); await sleep(300); const b = await page.locator('[data-tool=copy]').boundingBox(); await T.down(2, b.x + 20, b.y + 20); await sleep(40); await T.up(2); await T.up(1); s = await h.look(); assert.deepStrictEqual([s.cells, s.ghost], [[4, 4, 2900, 2900], [4, 3000]]);
});
run('near the edge the chart goes on by itself, evenly, and stops at once', {}, async ({ page, T }, h) => {
  await T.goTo(5000); await h.tool('select'); await h.drag([1, 5000], [3, 5300], true); const { G, s: { ppb, beat } } = await T.geo(), X = G.left + 3.5 * G.laneW, px = ppb / beat;
  const speed = async y => { await T.move(1, X, G.top + y); await sleep(60); const r = await page.evaluate(() => new Promise(done => { const v = window.__app.work.cur.open.view, all = []; let t0; requestAnimationFrame(function look(t) { t0 ??= t; all.push([t, v.view]); if (t - t0 < 400) requestAnimationFrame(look); else done(all); }); })); const [a, b] = [r[0], r.at(-1)]; return (b[1] - a[1]) * px / (b[0] - a[0]) * 1000; };
  const slow = await speed(25), fast = await speed(-35); assert(slow > 100 && slow < 200, `${slow} px/s`); assert(fast > 1200 && fast < 1900, `${fast} px/s`);
  await T.move(1, X, G.top + 120); await sleep(50); const a = await T.state(), c = await h.look(); await sleep(150); assert.strictEqual((await T.state()).time, a.time); assert.strictEqual(c.cells[2], 5000); assert(c.cells[3] > a.time + 500, 'the corner is under the finger');
  await T.move(1, X, G.top + 4); await sleep(300); await T.up(1); const up = (await T.state()).time; await sleep(400); assert(Math.abs((await T.state()).time - up) < 110, 'no more than onto a row'); const d = await h.look();
  assert(d.cells[3] > c.cells[3]); assert.strictEqual(d.cells[2], 5000);
  // down again, past the first row, to the beginning of the song
  await T.goTo(1500); await h.drag([2, 1500], [4, 1300], true); const e = (await T.geo()).G; await T.move(1, X, e.top + e.H + 30); await sleep(1500); await T.up(1); await T.settle(); const z = await T.state(); assert.strictEqual(z.time, z.from); assert.strictEqual((await h.look()).cells[3], 1500); assert((await h.look()).cells[2] <= 0);
});
run('a second finger scrolls while one draws; two without a drag zoom', {}, async ({ T }, h) => {
  await T.goTo(5000); await h.tool('select'); await h.drag([1, 5000], [3, 5200], true); const { G, s } = await T.geo(), y = G.top + 200;
  await T.down(2, 330, y); await T.glide(2, 330, y, 330, y + 186, 10); await sleep(150); const b = await T.state(); assert(Math.abs((b.time - 5000) * s.ppb / s.beat - 176) < 1, `${b.time}`); assert.strictEqual(b.ppb, s.ppb); assert.deepStrictEqual((await h.look()).cells, [1, 3, 5000, 5600]);
  await T.up(2); await sleep(300); await T.up(1); await T.settle(); assert.deepStrictEqual((await h.look()).cells, [1, 3, 5000, 5600]);
  await T.pinch([120, y + 60], [250, y], [140, y + 40], [230, y + 15]); const z = await T.settle(); assert(z.ppb < 150, `${z.ppb}`); assert.deepStrictEqual((await h.look()).cells, [1, 3, 5000, 5600]);
  const before = await T.notes(); await T.pinch([120, y], [250, y], [120, y + 120], [250, y + 120]); assert((await T.settle()).time > z.time); assert.deepStrictEqual((await h.look()).cells, [1, 3, 5000, 5600]); assert.deepStrictEqual(await T.notes(), before);
  // the strip as ever
  const strip = await T.page.locator('#strip').boundingBox(); await T.tap(strip.x + 200, strip.y + 20); await sleep(200); assert(Math.abs((await T.state()).time - z.time) > 2000); assert.deepStrictEqual((await h.look()).cells, [1, 3, 5000, 5600]);
});
run('the handles move their corner, across the other one too; beside them a new rectangle begins', {}, async ({ T }, h) => {
  await T.goTo(5000); await h.tool('select'); await h.drag([2, 5200], [4, 5500]); const g = await T.geo(), grip = async (x, y, dx, dy) => { await T.down(1, x, y); await sleep(100); await T.glide(1, x, y, x + dx, y + dy, 8); await sleep(300); await T.up(1); await sleep(40); };
  const L = g.G.laneW, X = l => g.G.left + l * L, Y = t => g.y(t);
  await grip(X(5) + 15, Y(5550) - 12, L, -44); assert.deepStrictEqual((await h.look()).cells, [2, 5, 5200, 5600]); await grip(X(2) - 12, Y(5150) + 16, -L, 88); assert.deepStrictEqual((await h.look()).cells, [1, 5, 5000, 5600]);
  await grip(X(6), Y(5650), -4 * L, 44 * 5); assert.deepStrictEqual((await h.look()).cells, [1, 1, 5000, 5100]); await h.drag([3, 5300], [5, 5600]); assert.deepStrictEqual((await h.look()).cells, [3, 5, 5300, 5600]);
  await h.tap(4, 5400); await grip(X(5) + 3, Y(5450) + 6, 0, -44); assert.deepStrictEqual((await h.look()).cells, [4, 4, 5400, 5500], 'one cell grows by its corner'); await h.drag([4, 5500], [6, 5500]); await T.tap(X(7) - 6, Y(5550) + 9); await sleep(40); assert.strictEqual((await h.look()).cells[0], 6, 'a tap on a handle is a tap');
});
run('COPY, FLIP, PASTE and a row of them; UNDO is one step each and takes the ghost along; only the new lines are in the file', {}, async ({ page, T }, h) => {
  const before = await T.notes(); await T.goTo(2600); await h.tool('select'); await h.drag([0, 2600], [6, 2900]); await h.tool('copy'); const c = await h.look(); assert.deepStrictEqual([c.ghost, c.cells], [[0, 3000], [0, 6, 2600, 2900]]); assert.deepStrictEqual(c.plan, { add: ['0:3000', '2:3133', '4:3266'], out: [] });
  await h.tool('flip'); assert.deepStrictEqual((await h.look()).plan.add, ['2:3266', '4:3133', '6:3000']); await h.tool('flip');
  await h.tool('paste'); assert.deepStrictEqual((await h.look()).ghost, [0, 3400]); await h.tool('paste'); const two = await T.notes(); assert.deepStrictEqual(two.filter(n => !before.includes(n)), ['0:3000', '2:3133', '4:3266', '0:3400', '2:3533', '4:3666']);
  await T.tapEl('#undo'); assert.strictEqual((await T.notes()).length, before.length + 3); assert.deepStrictEqual((await h.look()).ghost, [0, 3400]); await T.tapEl('#undo'); assert.deepStrictEqual(await T.notes(), before); assert(await page.locator('#undo').isDisabled()); assert.deepStrictEqual((await h.look()).ghost, [0, 3000]);
  await T.tapEl('#redo'); await T.tapEl('#redo'); assert.deepStrictEqual(await T.notes(), two); assert.deepStrictEqual((await h.look()).ghost, [0, 3800]);
  const text = b => new TextDecoder().decode(b).split('\r\n'), was = zip.openOsz(bytes).zip.entries.map(e => zip.readEntry(e)), out = await exported(page); for (const i of [1, 2, 3, 4]) assert(Buffer.from(out[i]).equals(Buffer.from(was[i]))); const [a, b] = [text(was[0]), text(out[0])];
  assert.deepStrictEqual(a.filter(l => !b.includes(l)), []); assert.deepStrictEqual(b.filter(l => !a.includes(l)).sort(), objects(7, [[0, 3000], [2, 3133], [4, 3266], [0, 3400], [2, 3533], [4, 3666]]).sort()); assert.deepStrictEqual(b.filter(l => a.includes(l)), a);
});
run('what collides is left out and marked before, what is there stays; over a red line the beats count; long notes keep their length', {}, async ({ page, T }, h) => {
  const reds = () => page.evaluate(() => { const cv = document.getElementById('cv'), d = cv.getContext('2d').getImageData(0, 0, cv.width, cv.height).data; let n = 0; for (let i = 0; i < d.length; i += 4) if (d[i] > 240 && Math.abs(d[i + 1] - 82) < 12 && Math.abs(d[i + 2] - 82) < 12) n++; return n; });
  await T.goTo(3800); await h.tool('select'); await h.drag([3, 3800], [5, 4100]); await sleep(600); const calm = await reds(); await h.tool('copy'); assert.deepStrictEqual((await h.look()).plan, { add: ['3:4400'], out: ['5:4200-5000'] }); await sleep(600); assert(await reds() > calm + 100, 'marked');
  await T.goTo(13400); await h.tap(0, 13600); const p = await h.look(); assert.deepStrictEqual(p.ghost, [0, 13600]); assert.deepStrictEqual(p.plan, { add: ['0:13800', '2:13600-14250'], out: [] }); // half a beat of 400 ms, and one and a half of 300
  await h.tap(6, 14100); assert.deepStrictEqual((await h.look()).ghost, [4, 14100]); await h.tap(0, 13600); await h.tool('flip'); assert.deepStrictEqual((await h.look()).plan.add, ['0:13600-14250', '2:13800']); await h.tap(1, 13800); const q = await h.look(); assert.deepStrictEqual(q.plan, { add: ['3:13950'], out: ['1:13800-14400'] });
  const before = await T.notes(); await h.tool('paste'); assert.deepStrictEqual((await T.notes()).filter(n => n !== '3:13950'), before); assert((await T.notes()).includes('3:13950')); await T.tapEl('#undo'); assert.deepStrictEqual(await T.notes(), before);
  // after a drag PASTE brings the ghost first; the next one writes
  await h.drag([2, 13600], [3, 13700]); assert.strictEqual((await h.look()).ghost, null); await h.tool('paste'); assert.deepStrictEqual([(await h.look()).ghost, (await h.look()).cells, await T.notes()], [[2, 13600], null, before]); await h.tool('paste'); assert.strictEqual((await T.notes()).length, before.length + 2); await T.tapEl('#undo');
  // the end of the song: what lies beyond it is not written, and with nothing to write there is no PASTE
  const { to } = await T.state(); await T.goTo(to); const last = (await T.state()).time; await h.tap(1, last); const e = await h.look(); assert.deepStrictEqual(e.plan.add, []); assert.strictEqual(e.plan.out.length, 2); assert.strictEqual(e.enabled, 'flip');
});
run('FLIP and DEL where the notes are; CUT is COPY then DEL', {}, async ({ page, T }, h) => {
  const before = await T.notes(); await T.goTo(1000); await h.tool('select'); await h.drag([0, 1000], [3, 1300]); await h.tool('flip'); assert.deepStrictEqual((await T.notes()).slice(0, 4).sort(), ['0:1100', '2:1200', '3:1000', '5:1300']); await h.tool('flip'); assert.deepStrictEqual(await T.notes(), before); assert.deepStrictEqual((await h.look()).cells, [0, 3, 1000, 1300]);
  await h.tool('copy'); await h.tool('del'); assert.strictEqual((await T.notes()).length, before.length - 3); await T.goTo(1000); await h.tap(0, 1000); await h.tool('paste'); assert.deepStrictEqual((await T.notes()).sort(), [...before].sort()); const out = await exported(page); assert(Buffer.from(out[0]).equals(Buffer.from(zip.readEntry(zip.openOsz(bytes).zip.entries[0]))), 'put back: the same bytes');
  // one that would hit what is outside is left out, and shown for a moment; pressed again, FLIP brings it back
  await T.goTo(3800); await T.tapEl('#select'); await T.tapAt(1, 4300); const more = await T.notes(); await h.tool('select'); await h.drag([1, 3800], [5, 4100]); await h.tool('flip'); let s = await h.look(); assert.deepStrictEqual([s.left, (await T.notes()).filter(n => !more.includes(n)), more.length - (await T.notes()).length], [['1:3800-4600'], [], 1]); await page.screenshot({ path: `${SHOTS}/select-9-left-out.png` });
  assert(s.enabled.includes('flip')); await h.tool('flip'); assert.deepStrictEqual(await T.notes(), more);
  // kept and opened again: the same file, and SELECT is off
  await T.goTo(3800); await h.drag([0, 3800], [6, 4100]); await h.tool('copy'); await h.tool('paste'); const full = p => p.evaluate(() => new TextDecoder().decode(window.__app.work.cur.open.draft().bytes)), text = await full(page), now = await T.notes(); assert(now.length > more.length);
  await sleep(1500); await page.reload(); await page.waitForSelector('#kept .item'); await page.locator('#kept .item').tap(); await page.waitForSelector('#work.on, #list.on'); await sleep(450); if (await page.locator('#list.on').count()) await openChart(page); assert.deepStrictEqual([await T.notes(), await full(page), (await h.look()).on], [now, text, false]);
});
run('PLAY and back, other screens, another chart, one that is locked', {}, async ({ page, T }, h) => {
  await T.goTo(5000); await h.tool('select'); await h.drag([0, 5300], [3, 5500]); await h.tool('copy'); await sleep(500); await T.tapEl('#play'); await T.playing(); assert.strictEqual(await pink(page), 0); await sleep(300); await T.tapEl('#stopBack'); await sleep(450);
  let s = await h.look(); assert.strictEqual(s.on, true); assert.deepStrictEqual(s.ghost, [0, 5600]); assert(await page.locator('#tools').isVisible()); await h.tool('paste');
  const leave = async nth => { await page.locator('#workBack').tap(); await page.waitForSelector('#list.on'); await sleep(420); await openChart(page, nth); await sleep(60); };
  await leave(0); s = await h.look(); assert.deepStrictEqual([s.on, s.ghost, s.cells], [false, null, null]); assert(await page.locator('#chips').isVisible()); await T.goTo(6000); await h.tool('select'); await h.tap(1, 6000); assert.strictEqual((await h.look()).enabled, 'paste flip', 'the same chart: the clip is still there');
  await leave(1); await h.tool('select'); await h.tap(1, (await T.state()).line); assert(!(await h.look()).can.includes('paste'), 'another chart'); await leave(3); assert(await page.locator('#select').isDisabled()); await T.tapEl('#select'); assert.strictEqual((await h.look()).on, false);
  await leave(0); await h.tool('select'); await page.locator('#workBack').tap(); await page.waitForSelector('#list.on'); await sleep(420); await openSetup(page, 0); await page.locator('.screen.on').getByLabel('8K', { exact: true }).tap(); await page.locator('#setupOpen').tap(); await page.waitForSelector('#work.on'); await sleep(60); assert.strictEqual((await h.look()).on, false);
  await h.tool('select'); await T.goTo(5000); await h.drag([6, 5000], [7, 5400]); await T.tapEl('#undo'); assert.strictEqual((await h.look()).cells, null, 'the lanes went away with UNDO');
});
for (const [nth, keys] of [[1, 4], [2, 10]])
  run(`${keys}K`, { nth, width: 320, height: 568 }, async ({ page, T }, h) => {
    const before = await T.notes(); await T.goTo(1000); await h.tool('select'); await h.drag([0, 1000], [keys - 1, 1300]); await h.tool('copy'); await h.tool('flip'); const { plan, ghost } = await h.look(); assert.deepStrictEqual(ghost, [0, 1400]);
    const first = before.filter(n => +n.split(':')[1] < 1400).map(n => n.split(':').map(Number)); assert.deepStrictEqual(plan.add, first.map(([l, t]) => `${keys - 1 - l}:${t + 400}`).filter(n => !before.includes(n)).sort()); await h.tool('paste'); assert(plan.add.every(n => plan && before.concat(plan.add).includes(n)));
    await T.goTo(6000); await h.tap(keys - 1, 6000); await page.screenshot({ path: `${SHOTS}/320-select-${keys}k.png` }); assert.deepStrictEqual((await h.look()).ghost, [0, 6000]); await h.drag([keys - 1, 6000], [keys - 1, 6000 + 200]); assert.deepStrictEqual((await h.look()).cells, [keys - 1, keys - 1, 6000, 6200]);
  });
for (const zoom of [176, 44])
  run(`(a) four measures mirrored behind themselves, ${zoom} px a beat`, {}, async ({ page, T }, h) => {
    await page.evaluate(z => { window.__app.work.cur.open.view.ppb = z; }, zoom); await T.goTo(1000); const t0 = Date.now(); await h.tool('select'); let g = await T.geo(); const X = g.x(6); h.n.drags++; await T.down(1, g.x(0), g.y(1000) + 5); await sleep(HOLD); await T.glide(1, g.x(0), g.y(1000) + 5, X, g.G.top + 70); await T.move(1, X, g.G.top - 25);
    for (;;) { g = await T.geo(); if (g.y(7300) > g.G.top + 70) break; await sleep(4); } await T.move(1, X, g.y(7300) + 5); await sleep(60); g = await T.geo(); await T.move(1, X, g.y(7300) + 5); await sleep(200); await T.up(1); await sleep(40);
    assert.deepStrictEqual((await h.look()).cells, [0, 6, 1000, 7300]); const src = (await h.look()).marked; await h.tool('copy'); await h.tool('flip'); await h.tool('paste'); const ms = Date.now() - t0, now = await T.notes(); for (const n of src) { const [l, t, e] = n.split(/[:-]/).map(Number); const [a, b] = [t, e || NaN].map(v => v + 6400); assert(now.includes(`${6 - l}:${a}${e ? '-' + b : ''}`) || now.some(m => m.startsWith(`${6 - l}:`) && Math.abs(+m.split(/[:-]/)[1] - a) <= 1), n); }
    assert.deepStrictEqual(h.n, { taps: 4, drags: 1 }); console.log(`       ${h.n.taps} taps, ${h.n.drags} drag, ${(ms / 1000).toFixed(1)} s without a person's pauses`);
  });
run('(b) one beat seven times over: the chart stays, the strip goes along', {}, async ({ T }, h) => {
  await T.goTo(5000); await T.tapAt(2, 5000); await T.tapAt(4, 5100); await T.tapAt(1, 5200); await T.tapAt(5, 5300); await h.tool('select'); await h.drag([0, 5000], [6, 5300]); const { time } = await T.state(); await h.tool('copy');
  for (let i = 0; i < 7; i++) { await h.tool('paste'); await sleep(100); assert.strictEqual((await h.look()).ghost[1], 5800 + i * 400); await h.marked(5750 + i * 400, 6150 + i * 400); } assert.strictEqual((await T.state()).time, time);
  const now = await T.notes(); for (const t of range(5000, 7800, 400)) assert([`2:${t}`, `4:${t + 100}`, `1:${t + 200}`, `5:${t + 300}`].every(n => now.includes(n)), `${t}`); assert.deepStrictEqual(h.n, { taps: 9, drags: 1 }); console.log(`       ${h.n.taps} taps, ${h.n.drags} drag`);
});
run('(c) one 1/4 row of two lanes, elsewhere', {}, async ({ T }, h) => {
  await T.goTo(5400); await T.tapAt(5, 5400); await h.tool('select'); await h.drag([5, 5400], [6, 5400]); await h.tool('copy'); await h.tap(1, 5700); await h.tool('paste'); const now = await T.notes(); assert(now.includes('1:5700') && now.includes('2:5700')); assert.strictEqual((await T.state()).line, 5400);
  assert.deepStrictEqual(h.n, { taps: 4, drags: 1 }); console.log(`       ${h.n.taps} taps, ${h.n.drags} drag`);
});
run('pictures', {}, async ({ page, T }, h) => {
  const shot = async n => { await sleep(600); await page.screenshot({ path: `${SHOTS}/select-${n}.png` }); };
  await T.goTo(2600); await h.tool('select'); await shot('1-empty'); await h.drag([1, 2700], [5, 3200], true); await shot('2-dragging'); await T.up(1); await shot('3-selected'); await h.drag([0, 2600], [6, 2900]); await h.tool('copy'); await shot('4-ghost'); await h.tool('flip'); await shot('5-ghost-flipped');
  await page.evaluate(() => { window.__app.work.cur.open.view.ppb = 130; }); await T.goTo(1000); await h.drag([0, 1000], [6, 2100]); await h.tool('copy'); await sleep(500); await T.goTo(3200); await h.tap(0, 3000); await shot('6-collision'); await page.evaluate(() => { window.__app.work.cur.open.view.ppb = 176; }); await T.goTo(3800); await h.drag([1, 3800], [5, 4200]); await shot('7-long'); await h.tool('copy'); await shot('7-long-ghost'); await T.tapEl('#select'); await shot('0-off'); await h.tool('select'); await h.drag([2, 4000], [3, 4000]); await shot('8-one-row');
});
await pool(jobs, 2);
await browser.close(); await closeCore(); finish();
