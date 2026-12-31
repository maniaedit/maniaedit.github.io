// The whole page, by touch. Usage: node e2e/run.mjs [part of a name]
import path from 'node:path';
import { readFileSync } from 'node:fs';
import { clickWav, closeCore, core, OBJECTS, packed, ROOT, sampleOsz } from './fixtures.mjs';
import { assert, chromium, finish, open, openChart, openFile, pool, sleep, test } from './lib.mjs';

const browser = await chromium.launch();
const { osu, zip } = await core();
const set = await sampleOsz();
const jobs = [];
const run = (name, opts, fn) => jobs.push(() => test(name, async () => {
  const c = await open(browser, opts);
  await fn(c);
  assert.deepStrictEqual(c.errors, [], 'console errors'); assert.deepStrictEqual(c.requests, [], 'network requests');
  if (!c.page.isClosed()) assert.deepStrictEqual(await c.page.evaluate(() => [scrollX, scrollY]), [0, 0]);
  await c.context.close();
}));
const start = async (c, nth = 0) => { await openFile(c.page, set.path); await openChart(c.page, nth); };
const saved = page => page.evaluate(() => window.__saved.map(s => ({ filename: s.filename, bytes: Array.from(s.bytes) })));
const exportNow = async page => { await page.locator('#workExport').tap(); await page.waitForFunction(() => !document.querySelector('#sheetSave').disabled); await page.locator('#sheetSave').tap(); await sleep(250); };
const stateText = page => page.locator('#sheetState').textContent();
const lines = b => new TextDecoder().decode(b).split('\r\n');

run('open, edit by touch, export, open the exported file again: only the edited lines differ', { host: 'saves' }, async c => {
  const { page, T } = c; await start(c);
  const before = await T.notes(); assert.strictEqual(before.length, OBJECTS.length);
  await T.tapAt(2, 1200); await T.tapAt(5, 1600);                                   // two new notes
  await T.tapAt(1, 1200);                                                           // one away
  await T.goTo(1700); await T.tapAt(2, 2007); await T.goTo(1000);                                                         // the one off the grid, away
  let g = await T.geo(); await T.down(1, g.x(6), g.y(1300) + 5); await sleep(260); await T.glide(1, g.x(6), g.y(1300) + 5, g.x(6), g.y(1700), 8); await sleep(120); await T.up(1); await sleep(40);
  let now = await T.notes();
  assert.deepStrictEqual(now.filter(n => !before.includes(n)), ['2:1200', '6:1300-1700', '5:1600']);
  assert.deepStrictEqual(before.filter(n => !now.includes(n)), ['1:1200', '2:2007']);
  for (let i = 0; i < 5; i++) await T.tapEl('#undo'); assert.deepStrictEqual(await T.notes(), before);
  for (let i = 0; i < 5; i++) await T.tapEl('#redo'); assert.deepStrictEqual(await T.notes(), now);
  await page.locator('#workExport').tap(); await page.waitForFunction(() => !document.querySelector('#sheetSave').disabled);
  assert.strictEqual(await page.locator('#sheetList').innerText().then(t => t.replace(/\s+/g, ' ').trim()), 'Hard +3 −2');
  assert.notStrictEqual(await stateText(page), '내보냄');
  await page.locator('#sheetSave').tap(); await page.waitForFunction(() => document.querySelector('#sheetState').textContent === '내보냄');
  const [file] = await saved(page); assert.strictEqual(file.filename, 'made-up set-edit.osz');
  const out = zip.openOsz(Uint8Array.from(file.bytes)), was = zip.openOsz(set.bytes);
  out.zip.entries.forEach((e, i) => { const w = was.zip.entries[i]; assert.strictEqual(e.name, w.name); if (i) assert.deepStrictEqual(e.packed, w.packed); });
  const a = lines(zip.readEntry(was.zip.entries[0])), b = lines(zip.readEntry(out.zip.entries[0]));
  assert.deepStrictEqual(b.filter(l => !a.includes(l)).length, 3); assert.deepStrictEqual(a.filter(l => !b.includes(l)), ['109,192,1200,1,0,0:0:0:0:', '182,192,2007,1,0,0:0:0:0:']);
  assert.deepStrictEqual(osu.parseOsu(zip.readEntry(out.zip.entries[0])).chart.notes.map(n => `${n.col}:${n.time}${n.end === null ? '' : '-' + n.end}`).sort(), now.sort());
  // and the page itself opens it
  await page.locator('#sheetClose').tap(); await page.locator('#workBack').tap(); await sleep(420); await page.locator('#listBack').tap();
  await page.setInputFiles('#file', { name: 'again.osz', mimeType: '', buffer: Buffer.from(file.bytes) }); await page.waitForSelector('#list.on'); await openChart(page);
  assert.deepStrictEqual((await T.notes()).sort(), now.sort());
});

run('export without an edit gives the same bytes', { host: 'saves' }, async c => {
  await start(c); await exportNow(c.page);
  assert.strictEqual((await c.page.locator('#sheetList').innerText()).trim(), '바뀐 것 없음');
  const [f] = await saved(c.page); assert(Buffer.from(f.bytes).equals(Buffer.from(set.bytes)));
});
for (const [host, want, count] of [['declines', '취소됨'], ['fails', '저장 안 됨'], ['isnull', '이 화면에서는 저장할 수 없음']])
  run(`export: host "${host}" -> ${want}`, { host }, async c => {
    await start(c); await c.T.tapAt(2, 1200); await c.page.locator('#workExport').tap(); await sleep(400);
    if (await c.page.locator('#sheetSave').isEnabled()) { await c.page.locator('#sheetSave').tap(); await sleep(200); }
    assert.strictEqual(await stateText(c.page), want); void count;
  });
run('export: an ordinary page downloads the .osz and says no more than that it has begun', { host: 'none' }, async c => {
  await start(c); await c.T.tapAt(2, 1200); await c.page.locator('#workExport').tap(); await sleep(400);
  assert.strictEqual(await c.page.locator('#sheetSave').innerText(), '저장'); const [d] = await Promise.all([c.page.waitForEvent('download'), c.page.locator('#sheetSave').tap()]);
  assert.strictEqual(await stateText(c.page), '저장 시작함'); assert.strictEqual(d.suggestedFilename(), 'made-up set-edit.osz');
  const bytes = new Uint8Array(readFileSync(await d.path())); assert.strictEqual(zip.openOsz(bytes).difficulties[0].doc.chart.notes.length, OBJECTS.length + 1);
  assert.match(await c.page.evaluate(() => window.__log.export), /^started \d+ B$/);
  assert.strictEqual(await c.page.locator('#sheetFacts').innerText(), '', 'nothing is wrong, so nothing is said');
});
run('export: a host that refuses .osz takes the same bytes as .zip', { host: 'allowlist' }, async c => {
  await start(c); await c.T.tapAt(2, 1200); await exportNow(c.page);
  assert.match(await stateText(c.page), /\.zip/); assert.strictEqual(await c.page.locator('#sheetSave').innerText(), '.zip으로 저장'); assert.deepStrictEqual(await saved(c.page), []);
  await c.page.locator('#sheetSave').tap(); await sleep(200);
  assert.match(await stateText(c.page), /^내보냄.*\.zip/); const [f] = await saved(c.page); assert.strictEqual(f.filename, 'made-up set-edit.osz.zip'); assert.strictEqual(await c.page.locator('#sheetName').innerText(), f.filename);
  await c.page.locator('#sheetClose').tap(); await c.page.locator('#workExport').tap(); await sleep(300); assert.match(await stateText(c.page), /이름 끝의 \.zip/); assert.strictEqual(await c.page.locator('#sheetName').innerText(), f.filename);
  assert.strictEqual(zip.openOsz(Uint8Array.from(f.bytes)).difficulties[0].doc.chart.notes.length, OBJECTS.length + 1);
});
run('export: a host that answers late', { host: 'late' }, async c => {
  await openFile(c.page, set.path); await c.page.locator('#listExport').tap(); await sleep(300);
  assert(await c.page.locator('#sheetSave').isDisabled()); await c.page.waitForFunction(() => !document.querySelector('#sheetSave').disabled, null, { timeout: 4000 });
  await c.page.locator('#sheetSave').tap(); await sleep(200); assert.strictEqual(await stateText(c.page), '내보냄');
});

run('export: the card closed and opened during a save keeps that save and shows how it ended', { host: 'slow' }, async c => {
  const { page, T } = c; await start(c); await T.tapAt(2, 1200); await exportNow(page); await page.locator('#sheetClose').tap(); await sleep(60); await page.locator('#workExport').tap(); await sleep(250);
  assert.strictEqual(await stateText(page), '저장 중…'); assert(await page.locator('#sheetSave').isDisabled());
  await page.waitForFunction(() => document.querySelector('#sheetState').textContent === '내보냄'); assert(await page.locator('#sheetSave').isEnabled()); assert.strictEqual((await saved(page)).length, 1);
  // ended while the card was closed; then something changed
  await page.locator('#sheetSave').tap(); await sleep(60); await page.locator('#sheetClose').tap(); await sleep(1500); await page.locator('#workExport').tap(); await sleep(250); assert.strictEqual(await stateText(page), '내보냄'); await page.locator('#sheetClose').tap();
  await T.tapAt(3, 1200); await page.locator('#workExport').tap(); await sleep(250); assert.strictEqual(await stateText(page), ''); await page.locator('#sheetSave').tap(); await sleep(60); await page.locator('#sheetClose').tap(); await T.tapAt(4, 1200); await page.locator('#workExport').tap(); await sleep(1500);
  assert.strictEqual(await stateText(page), '', 'the note added during the save is not exported yet'); assert(await page.locator('#sheetSave').isEnabled()); assert.strictEqual((await saved(page)).length, 3);
});
run('a note with a hitsound, deleted and tapped back in, is exported with it; as a long note too', { host: 'saves' }, async c => {
  const { page, T } = c; await start(c); await T.tapAt(6, 1000); await T.tapAt(6, 1000); await T.tapAt(3, 1200); await exportNow(page);
  assert.strictEqual(await page.locator('#sheetList').innerText().then(t => t.replace(/\s+/g, ' ').trim()), 'Hard +1 −0'); await page.locator('#sheetClose').tap();
  await T.tapAt(6, 1000); const g = await T.geo(); await T.down(1, g.x(6), g.y(1000) + 5); await sleep(260); await T.glide(1, g.x(6), g.y(1000) + 5, g.x(6), g.y(1400), 8); await sleep(120); await T.up(1); await exportNow(page);
  assert.strictEqual(await page.locator('#sheetList').innerText().then(t => t.replace(/\s+/g, ' ').trim()), 'Hard +2 −1');
  const [a, b] = (await saved(page)).map(f => lines(zip.readEntry(zip.openOsz(Uint8Array.from(f.bytes)).zip.entries[0])));
  assert(a.includes('475,192,1000,5,8,2:3:1:70:clap.wav')); assert(b.includes('475,192,1000,132,8,1400:2:3:1:70:clap.wav'));
});
/** The set under another title: that is what the first screen shows. */
const titled = title => Buffer.from(zip.writeZip(null, new Map(), zip.openOsz(set.bytes).zip.entries.map(e => ({ name: e.name, data: /\.osu$/.test(e.name) ? new TextEncoder().encode(new TextDecoder().decode(zip.readEntry(e)).replace('TitleUnicode:지어낸 곡', `TitleUnicode:${title}`)) : zip.readEntry(e) }))));
run('edits of other files are never thrown away: a fifth and sixth file only push out what has none', {}, async c => {
  const { page, T } = c, small = async name => { await page.setInputFiles('#file', { name, mimeType: '', buffer: titled(name.replace('.osz', '')) }); await page.waitForSelector('#list.on'); }, home = async () => { await page.locator('#listBack').tap(); await sleep(250); };
  for (let i = 1; i <= 5; i++) { await small(`e${i}.osz`); await openChart(page); await T.tapAt(3, 1200); await page.locator('#workBack').tap(); await sleep(420); await home(); }
  for (const n of ['look1.osz', 'look2.osz']) { await small(n); await sleep(420); await home(); }
  assert.deepStrictEqual((await page.locator('#kept .item b').allInnerTexts()).sort(), ['e1', 'e2', 'e3', 'e4', 'e5', 'look2']);
  await page.locator('#kept .item', { hasText: 'e1' }).tap(); await page.waitForSelector('#work.on'); assert.strictEqual((await T.notes()).length, OBJECTS.length + 1);
});

run('slow pinches zoom like the fingers and write nothing', {}, async c => {
  const { T } = c; await start(c); await T.goTo(8000); const before = await T.notes();
  for (const [ms, rest, f] of [[800, 0, [1, 1]], [1200, 0, [1, 1]], [600, 250, [1, 1]], [1200, 0, [0, 2]], [1200, 250, [2, 0]]]) {
    const { ppb } = await T.state(), up = ppb < 200 ? 1 : -1, y1 = up > 0 ? 320 : 370, y2 = up > 0 ? 250 : 200, at = s => [[1, 110, y1 + up * f[0] * 50 * s], [2, 270, y2 - up * f[1] * 50 * s]], d = s => Math.hypot(160, at(s)[0][2] - at(s)[1][2]);
    await T.down(1, 110, y1); await T.down(2, 270, y2); await sleep(rest); const t0 = Date.now(); for (let s = 0; s < 1;) { s = Math.min(1, (Date.now() - t0) / ms); await T.moveAll(at(s)); await sleep(8); }
    await T.up(2); await sleep(20); await T.up(1); const s = await T.settle();
    assert.deepStrictEqual(await T.notes(), before, `${ms} ms after ${rest}, ${f}`); assert(Math.abs(s.ppb / ppb / (d(1) / d(0)) - 1) < 0.01, `x${s.ppb / ppb}, fingers x${d(1) / d(0)}`);
  }
});
run('zoomed out, a tap at a drawn line writes there, and the chip that is too fine shows it', {}, async c => {
  const { page, T } = c; await start(c); await page.evaluate(() => { const w = window.__app.work; w.cur.open.view.ppb = 44; w.setSnap(16); }); let g = await T.goTo(16500); assert.strictEqual(g.s.rows, 4); const before = await T.notes();
  for (const [l, t, low] of [[0, 17000, 4.3], [1, 17100, 6.7], [2, 17200, 9.2], [3, 17300, 6.7], [4, 17400, 4.3], [5, 17500, 9.2]]) { await T.tap(g.x(l), g.y(t) + low, 45); await sleep(30); }
  assert.deepStrictEqual((await T.notes()).filter(n => !before.includes(n)), ['0:17000', '1:17100', '2:17200', '3:17300', '4:17400', '5:17500']);
  assert.strictEqual(await page.locator('#chips .far').innerText(), '1/16'); await page.evaluate(() => { const w = window.__app.work; w.cur.open.view.ppb = 176; w.invalidate(); }); await sleep(60); assert.strictEqual(await page.locator('#chips .far').count(), 0); assert.strictEqual((await T.state()).rows, 16);
});
run('pinch: zooms about the fingers, writes nothing, the finger left behind writes nothing', { host: 'none' }, async c => {
  const { T } = c; await start(c); await T.goTo(8000); const before = await T.notes();
  for (const [a0, b0, a1, b1] of [[[100, 330], [280, 260], [60, 440], [320, 170]], [[60, 450], [320, 160], [130, 340], [250, 280]], [[190, 200], [200, 420], [185, 260], [205, 330]]]) {
    let g = await T.geo(); const mid = (a0[1] + b0[1]) / 2, time = g.timeAt(mid), ppb = g.s.ppb, r = Math.hypot(a1[0] - b1[0], a1[1] - b1[1]) / Math.hypot(a0[0] - b0[0], a0[1] - b0[1]);
    await T.pinch(a0, b0, a1, b1, 12, false);
    g = await T.geo(); const mid1 = (a1[1] + b1[1]) / 2, off = Math.abs(g.y(time) - mid1);
    assert(off < 1.5, `the beat moved ${off} px away from the fingers`); assert(r > 1 ? g.s.ppb > ppb * 1.1 : g.s.ppb < ppb * 0.9, `${ppb} -> ${g.s.ppb} at ${r}`);
    await T.up(1); await sleep(400); await T.up(2); const s = await T.settle();
    const row = 400 / s.div; assert(Math.abs((s.line - 1000) / row - Math.round((s.line - 1000) / row)) < 1e-6, 'rests on a row');
  }
  assert.deepStrictEqual(await T.notes(), before);
  const { ppb } = await T.state(); await c.page.evaluate(() => { window.__app.work.setSnap(8); }); assert.strictEqual((await T.state()).ppb, ppb, 'snap and zoom are independent');
});
run('chords tapped by overlapping thumbs do not zoom, and every note is written', {}, async c => {
  const { T } = c; await start(c); const g = await T.goTo(16000), ppb = g.s.ppb;
  for (let i = 0; i < 5; i++) {
    const y = g.y(16100 + i * 100) + 5, a = g.x(i % 3), b = g.x(4 + i % 3);
    await T.down(1, a, y); await sleep(8); await T.down(2, b, y); await T.moveAll([[1, a - 5, y + 8], [2, b + 5, y - 8]]); await sleep(20); await T.up(1); await T.up(2); await sleep(15);
  }
  const s = await T.settle(); assert.strictEqual(s.ppb, ppb);
  assert.strictEqual((await T.notes()).filter(n => Number(n.split(':')[1]) >= 16000).length, 10);
});
run('scroll swipes write nothing; a gripping thumb does not turn them into zoom', {}, async c => {
  const { T } = c; await start(c); await T.goTo(8000); const before = await T.notes(), { ppb } = await T.state();
  for (let i = 0; i < 12; i++) { const up = i % 2 ? 1 : -1, x = 30 + (i * 53) % 320; await T.down(1, x, 330 - up * 60); for (let k = 1; k <= 5; k++) { await T.move(1, x + k, 330 - up * 60 + up * k * 20); await sleep(6); } await T.up(1); await sleep(i % 3 ? 15 : 200); }
  await T.settle(); await T.down(1, 30, 480); await sleep(700); await T.drag(300, 200, 300, 400, 10, 2); await T.up(1); const s = await T.settle();
  assert.strictEqual(s.ppb, ppb); assert.deepStrictEqual(await T.notes(), before);
});

run('play, seek, stop here and stop back; touches while playing write nothing; the tick sounds are on the notes', {}, async c => {
  const { page, T } = c; await start(c); await T.goTo(5000); const before = await T.notes();
  await page.evaluate(() => { window.__ticks = []; const p = window.__app.work; const tryHook = setInterval(() => { if (!p.player) return; clearInterval(tryHook); const cl = p.player.clock; window.__when = t => cl.audioTimeOf(t); }, 1);
    const proto = AudioBufferSourceNode.prototype, start = proto.start; proto.start = function (when, from) { window.__ticks.push([this.buffer.duration, when, from]); return start.call(this, when, from); }; });
  await T.tapEl('#play'); await page.waitForSelector('#work.play'); await sleep(1500);
  const t1 = (await T.state()).time; assert(t1 > 5900 && t1 < 6700, `after 1.5 s at ${t1}`);
  const off = await page.evaluate(() => { const starts = window.__ticks.filter(t => t[0] < 0.1), song = window.__ticks.find(t => t[0] > 1); return { n: starts.length, dist: starts.map(t => { let best = 1e9; for (const n of window.__app.work.cur.open.chart.notes.sorted) best = Math.min(best, Math.abs(window.__when(n.time) - t[1])); return best; }), song: song[1] - window.__when(song[2] * 1000) }; });
  assert(off.n >= 5 && off.n <= 11, `${off.n} ticks`); assert(Math.max(...off.dist) < 1e-6); assert(Math.abs(off.song) < 1e-6, `song starts ${off.song} s off`);
  const g = await T.geo(); for (let i = 0; i < 4; i++) await T.tap(g.x(i), g.G.top + 100 + i * 70);
  await T.pinch([100, 200], [280, 300], [60, 120], [330, 400]);
  assert.deepStrictEqual(await T.notes(), before);
  const b = await page.locator('#strip').boundingBox(); await T.drag(b.x + 100, b.y + 22, b.x + 250, b.y + 22); await sleep(400);     // seek
  const s2 = await T.state(), want = (250 - 32) / (384 - 64) * (s2.to - s2.from) + s2.from; assert(s2.time > want && s2.time < want + 1200, `seek to ${want}, now ${s2.time}`);
  await T.tapEl('#stopHere'); let s = await T.settle(); assert.strictEqual(s.mode, 'edit'); assert(Math.abs(s.line - s2.time) < 900); assert.strictEqual(s.line, s.time, 'the picture stays where it was stopped');
  { const { G } = await T.geo(); await T.drag(200, G.top + 150, 200, G.top + 230); s = await T.settle(); assert(Math.abs((s.line - 1000) / 100 % 1) < 1e-6, 'after a scroll it is on a row again'); }
  await T.goTo(5000); await sleep(400); await T.tapEl('#play'); await page.waitForSelector('#work.play'); await sleep(700); await T.tapEl('#stopBack'); s = await T.settle(); assert.strictEqual(s.line, 5000);
  assert.deepStrictEqual(await T.notes(), before);
  const a = await page.evaluate(() => window.__log.audio); assert.strictEqual(a.state, 'running'); assert(a.peak > 0.01, `silent: ${a.peak}`);
});
run('the wait moves only the picture and is not in the file; speed and tick switch while playing; the song ends by itself', { host: 'saves' }, async c => {
  const { page, T } = c;
  await start(c); await T.goTo(5000); await T.tapEl('#play'); await T.playing(); await T.tapEl('#work [data-sound]'); const track = page.locator('#sound .line .track');
  const b = await track.boundingBox(); await T.drag(b.x + 10, b.y + 24, b.x + b.width + 16, b.y + 24);
  // how far the drawn time is behind the song time of the sound (whole frames and audio blocks make it a little uneven)
  const lag = () => page.evaluate(async () => { const w = window.__app.work, all = []; for (let i = 0; i < 21; i++) { await new Promise(requestAnimationFrame); all.push(w.player.clock.songTime(window.__audio.now()) - w.playTime); } return all.sort((a, b) => a - b)[10]; });
  await sleep(600); const max = await lag(); assert(Math.abs(max - 800) < 30, `the picture is ${max} ms behind at the right end`);
  await T.drag(b.x + b.width - 1, b.y + 24, b.x - 20, b.y + 24); await sleep(300); const min = await lag(); assert(Math.abs(min) < 30, `${min} ms at the left end`);
  await T.tapEl('#work [data-sound]'); await T.tapEl('#sv'); for (let i = 0; i < 3; i++) await T.tapEl('#faster'); assert.match(await page.locator('#speed').innerText(), /^8\.3/); const fast = await page.locator('#faster').boundingBox(); await T.tap(fast.x + 20, fast.y + 20, 700); assert.match(await page.locator('#speed').innerText(), /^1[0-3]\.0/); await T.tapEl('#tick');
  const st = await page.locator('#strip').boundingBox(); await T.tap(st.x + 384 - 34, st.y + 22); await sleep(1800); assert.strictEqual((await T.state()).mode, 'edit', 'ended');
  await exportNow(page); const [f] = await saved(page); assert(Buffer.from(f.bytes).equals(Buffer.from(set.bytes)));
});
for (const width of [384, 320])
  run(`marks lie beside the chart, not on it, the same in PLAY, ${width} px`, { width, height: 640 }, async c => {
    const { page, T } = c; await start(c);
    const look = () => page.evaluate(() => {
      const box = e => { const r = e.getBoundingClientRect(); return [r.left, r.top, r.right, r.bottom]; };
      return { chart: box(document.querySelector('#cv')), strip: box(document.querySelector('#strip')), width: innerWidth, texts: [...document.querySelectorAll('#badges > *')].filter(e => e.textContent && e.offsetParent).map(e => { const r = document.createRange(); r.selectNodeContents(e); return [e.textContent, ...box(r)]; }) };
    });
    const check = (l, want) => {
      assert.deepStrictEqual(l.texts.map(t => t[0]), want);
      let right = 0; for (const [text, x0, , x1, y1] of l.texts) { assert(x0 >= right && x1 <= l.width, `${text} ${x0}-${x1} after ${right}`); right = x1; assert(y1 <= l.strip[1] + 1 && y1 <= l.chart[1], `${text} reaches down to ${y1}`); }
    };
    check(await look(), []);
    await page.evaluate(() => { for (const e of document.querySelectorAll('[data-unkept]')) e.textContent = '이 화면을 닫으면 사라짐'; document.querySelector('#mute').textContent = '소리 없음'; }); await sleep(100);
    check(await look(), ['이 화면을 닫으면 사라짐', '소리 없음']);
    // what is drawn is still what is hit
    await T.tapAt(3, 1200); assert((await T.notes()).includes('3:1200'));
    const was = await look(); await T.tapEl('#play'); await T.playing(); assert.deepStrictEqual(await look(), was);
    // the longest time there is, and what PLAY says beside it
    const [t, st] = await page.evaluate(() => { document.querySelector('#where span').textContent = '12:34.567  ·  M1234'; document.querySelector('#status').textContent = '소리 없음'; return [document.querySelector('#where span'), document.querySelector('#status')].map(e => { const r = document.createRange(); r.selectNodeContents(e); const b = r.getBoundingClientRect(); return [b.left, b.right]; }); }); assert(t[1] < st[0] && st[1] <= width - 48, `${t} ${st}`);
    await T.tapEl('#stopHere'); const gap = await page.evaluate(() => { document.querySelector('#where span').textContent = '12:34.567  ·  M1234'; const r = document.createRange(); r.selectNodeContents(document.querySelector('#where span')); return document.querySelector('#work [data-report]').getBoundingClientRect().left - r.getBoundingClientRect().right; }); assert(gap >= 0, `${gap} px beside the time in EDIT`);
  });
run('a mark that comes up under a thumb waits for it; the tap still counts', {}, async c => {
  const { page, T } = c; await start(c); const g = await T.geo(); await T.down(1, g.x(3), g.y(1200) + 5);
  await page.evaluate(() => { const w = window.__app.work; w.mark(document.querySelector('#badges [data-unkept]'), '이 화면을 닫으면 사라짐'); }); await sleep(60); assert.strictEqual((await T.geo()).G.top, g.G.top);
  await T.up(1); await sleep(80); assert((await T.notes()).includes('3:1200')); const after = await T.geo(); assert.strictEqual(after.G.top, g.G.top + 20); assert(Math.abs(after.y(1200) - g.y(1200)) < 1, 'the notes stay where they were on the glass');
});
run('the strip jumps far, and leaves the 32 px at both sides alone', {}, async c => {
  const { page, T } = c; await start(c); const b = await page.locator('#strip').boundingBox(), before = (await T.settle()).line;
  await T.drag(b.x + 12, b.y + 22, b.x + 200, b.y + 22); await T.drag(b.x + 372, b.y + 22, b.x + 200, b.y + 22); assert.strictEqual((await T.settle()).line, before);
  await T.drag(b.x + 60, b.y + 22, b.x + 330, b.y + 22); const s = await T.settle(); assert(s.line > s.to * 0.88, `at ${s.line} of ${s.to}`);
});
run('the strip: its lowest px and a second thumb during a long note do nothing', {}, async c => {
  const { page, T } = c; await start(c); let g = await T.goTo(16000); await T.tap(200, g.G.top - 3, 40); await T.tap(200, g.G.top - 9, 40); assert.strictEqual((await T.settle()).line, 16000);
  g = await T.geo(); const b = await page.locator('#strip').boundingBox(); await T.down(1, g.x(3), g.y(16200) + 5); await sleep(260); await T.glide(1, g.x(3), g.y(16200) + 5, g.x(3), g.y(16500), 6); await T.down(2, b.x + 100, b.y + 20); await sleep(100); await T.up(2);
  await T.glide(1, g.x(3), g.y(16500), g.x(3), g.y(16600), 4); await sleep(120); await T.up(1); assert.strictEqual((await T.settle()).line, 16000); assert((await T.notes()).includes('3:16200-16600'));
});
run('when the song ends by itself EDIT is back at the start; a finger that lands then does nothing', {}, async c => {
  const { page, T } = c; await start(c); await T.goTo(15000); await T.tapAt(1, 15300); const before = await T.notes();
  for (const where of ['#stopBack', '#stopHere', 'chart']) {
    await T.goTo(14000); await sleep(400); await T.tapEl('#play'); await page.waitForSelector('#work.play'); await sleep(450); const st = await page.locator('#strip').boundingBox(), b = await page.locator(where === 'chart' ? '#cv' : where).boundingBox(); await T.tap(st.x + 350, st.y + 20);
    await T.ended(); await T.tap(b.x + b.width / 2, b.y + b.height / 2, 40); await sleep(200); const s = await T.settle();
    assert.deepStrictEqual([s.mode, s.line, s.starting], ['edit', 14000, false], where); assert.deepStrictEqual(await T.notes(), before, where);
  }
});
run('double taps on PLAY and on both stop buttons act once', {}, async c => {
  const { page, T } = c; await start(c); await T.goTo(8000); await T.tapAt(1, 8300); const before = await T.notes(), twice = async sel => { const b = await page.locator(sel).boundingBox(), x = b.x + b.width / 2, y = b.y + b.height / 2; await T.tap(x, y, 40); await sleep(110); await T.tap(x, y, 40); await sleep(350); };
  { await T.tapEl('#play'); await T.playing(); await T.tapEl('#stopBack'); await T.tapEl('#play'); await page.waitForSelector('#work.play', { timeout: 3000 }); await T.playing(); await T.tapEl('#stopBack'); }          // the other thumb may start again at once
  for (const stop of ['#stopBack', '#stopHere']) { await sleep(450); await twice('#play'); assert.strictEqual((await T.state()).mode, 'play'); await twice(stop); assert.strictEqual((await T.state()).mode, 'edit'); assert.deepStrictEqual(await T.notes(), before); }
});
run('audio that is slow to come back: the song joins in, and "no sound" goes away', {}, async c => {
  const { page, T } = c;
  await page.evaluate(() => { const p = AudioContext.prototype, r = p.resume; window.__block = false; p.resume = function () { return window.__block ? new Promise(() => {}) : r.call(this); }; const o = BaseAudioContext.prototype, d = o.decodeAudioData; o.decodeAudioData = function (...a) { window.__ctx = this; return d.apply(this, a); }; window.__starts = []; const q = AudioBufferSourceNode.prototype, s = q.start; q.start = function (w, f) { if (this.buffer.duration > 1) window.__starts.push([w, f]); return s.call(this, w, f); }; });
  await start(c); await T.goTo(5000); await page.evaluate(async () => { window.__app.work.cur; window.__block = true; await window.__ctx.suspend(); });
  await T.tapEl('#play'); await page.waitForSelector('#work.play'); await sleep(60); assert.strictEqual(await page.locator('#status').innerText(), '소리 없음'); assert.strictEqual(await page.locator('#mute').innerText(), '', 'the file has a sound'); await sleep(500); assert((await T.state()).time > 5250); assert.strictEqual(await page.evaluate(() => window.__starts.length), 0);
  await page.evaluate(() => { window.__block = false; return window.__ctx.resume(); }); await sleep(600);
  const r = await page.evaluate(() => { const { player } = window.__app.work, [when, from] = window.__starts[0]; return { n: window.__starts.length, off: Math.abs(when - player.clock.audioTimeOf(from * 1000)), lag: player.clock.songTime(window.__ctx.currentTime) - window.__app.work.playTime }; });
  assert.strictEqual(r.n, 1); assert(r.off < 1e-6 && Math.abs(r.lag) < 60, JSON.stringify(r)); assert.strictEqual(await page.locator('#status').innerText(), ''); await T.tapEl('#stopHere');
});
run('view-only charts scroll and play but refuse to write', {}, async c => {
  const { page, T } = c; await start(c, 3);
  const before = await T.notes(); await T.tapAt(2, 1200); await T.tapAt(0, 1000); const g = await T.geo(); await T.down(1, g.x(1), g.y(1300)); await sleep(260); await T.glide(1, g.x(1), g.y(1300), g.x(1), g.y(1600)); await T.up(1);
  assert.deepStrictEqual(await T.notes(), before); assert.strictEqual(await page.locator('#lock').innerText(), '보기 전용');
  const l0 = (await T.settle()).line; await T.drag(200, 200, 200, 330); assert((await T.settle()).line > l0); await T.tapEl('#play'); await page.waitForSelector('#work.play'); await sleep(900); await T.tapEl('#stopHere'); await page.locator('#workBack').tap();
  await page.locator('#charts .item').nth(4).tap(); assert.strictEqual(await page.locator('.screen.on').getAttribute('id'), 'list');
});
run('a 4K chart is written in its four lanes, and the lanes follow another key count', {}, async c => {
  const { page, T } = c; await start(c, 2);
  const before = await T.notes(); const lanes = async () => { const { G } = await T.geo(); return Math.round(G.W / G.laneW); }; assert.strictEqual(await lanes(), 4); await T.goTo(6000);
  for (const lane of [0, 1, 2, 3]) await T.tapAt(lane, 6300);
  const added = (await T.notes()).filter(n => !before.includes(n)); assert.deepStrictEqual(added, ['0:6300', '1:6300', '2:6300', '3:6300']);
  await page.evaluate(() => { const { song, work } = window.__app; song.setKeys(2, 6); work.invalidate(); }); await sleep(60);
  assert.strictEqual(await lanes(), 6); await T.tapAt(5, 6500); assert((await T.notes()).includes('5:6500')); await T.tapEl('#play'); await page.waitForSelector('#work.play'); await sleep(900); await T.tapEl('#stopHere'); await page.waitForSelector('#undo');
  for (let i = 0; i < 6; i++) await T.tapEl('#undo'); assert.deepStrictEqual(await T.notes(), before); assert.strictEqual(await lanes(), 4);
});
run('broken and foreign files: one sentence, and the page goes on', {}, async c => {
  const { page } = c, put = (name, b) => page.setInputFiles('#file', { name, mimeType: '', buffer: Buffer.from(b) }).then(() => sleep(250)).then(() => page.locator('#homeNote').innerText());
  assert.strictEqual(await put('a.osz', 'hello'), '.osz 파일이 아님'); assert.strictEqual(await put('a.osz', set.bytes.slice(0, 30000)), '파일이 깨져 있음'); assert.strictEqual(await put('a.osz', set.bytes.slice(0, -1)), '파일이 깨져 있음');
  const hurt = set.bytes.slice(); hurt[0] = 1; assert.strictEqual(await put('a.osz', hurt), '파일이 깨져 있음');
  assert.strictEqual(await put('a.zip', zip.writeZip(null, new Map(), [{ name: 'x.txt', data: Uint8Array.of(1, 2) }])), '파일 안에 난이도가 없음');
  await openFile(page, set.path); await openChart(page);
});
run('a set without its sound still edits and plays', {}, async c => {
  const { page, T } = c, bytes = zip.writeZip(null, new Map(), [{ name: 'a.osu', data: zip.readEntry(zip.openOsz(set.bytes).zip.entries[0]) }]);
  await page.setInputFiles('#file', { name: 'mute.osz', mimeType: '', buffer: Buffer.from(bytes) }); await page.waitForSelector('#list.on'); await openChart(page); await sleep(50);
  assert.strictEqual(await page.locator('#mute').innerText(), '소리 없음'); await T.tapEl('#play'); await page.waitForSelector('#work.play'); const a = (await T.state()).time; await sleep(500); assert((await T.state()).time > a + 300);
});

run('edits are kept: closing the page right after an edit, then "이어서" goes on at the same place', {}, async c => {
  const { page, T, context } = c; await start(c); await T.goTo(6000); await T.tapAt(3, 6300); await T.tapAt(5, 6300); const notes = await T.notes();
  await page.close({ runBeforeUnload: false }); const d = await open(browser, { context }); await d.page.waitForSelector('#kept .item');
  assert.match(await d.page.locator('#kept .item').innerText(), /^지어낸 곡\s+아무개\s+\d+\/\d+ \d\d:\d\d$/); await d.page.locator('#kept .item').tap(); await d.page.waitForSelector('#work.on'); await sleep(200);
  assert.deepStrictEqual(await d.T.notes(), notes); assert.strictEqual((await d.T.settle()).line, 6000); assert.deepStrictEqual(d.errors, []);
  assert.strictEqual(await d.page.locator('#badges [data-unkept]').innerText(), '');
});
run('settings, key counts and new difficulties are kept like notes, also when the page is closed at once', {}, async c => {
  const { page, context } = c; await start(c); await page.locator('#workBack').tap();
  const export_ = p => p.evaluate(() => Array.from(window.__app.song.export()));
  await page.evaluate(() => { const { song, keeper } = window.__app; song.settings(0).set('od', 9.3); song.settings(0).set('name', '새 이름'); song.info.set('titleUnicode', '日本 곡'); song.info.set('preview', song.place.time); song.setKeys(1, 5); song.blank(4, 4, '4K'); song.chart(song.copy(2, 'Two')).chart.edit(g => g.add({ col: 1, time: 9000, end: null })); keeper.edited(); });
  const before = await export_(page);
  await page.close({ runBeforeUnload: false }); const d = await open(browser, { context }); await d.page.waitForSelector('#kept .item'); await d.page.locator('#kept .item').tap(); await d.page.waitForSelector('#list.on');
  assert.deepStrictEqual(await export_(d.page), before); const charts = zip.openOsz(Uint8Array.from(before)).difficulties.map(x => `${x.doc.info.difficulty} ${x.doc.chart.keys}`);
  assert.deepStrictEqual(charts, ['새 이름 7', 'Easy 5', '4K Normal 4', 'Fraction 7', 'Other mode 7', '4K 4', 'Two 4']); assert.deepStrictEqual(d.errors, []);
});
run('the practice song is kept from its first edit on', {}, async c => {
  const { page, T, context } = c; await page.locator('#demo').tap(); await page.waitForSelector('#work.on'); await page.waitForFunction(() => window.__app.work.state().sound !== 'loading');
  await page.reload(); await sleep(300); assert.strictEqual(await page.locator('#kept .item').count(), 0);
  await page.locator('#demo').tap(); await page.waitForSelector('#work.on'); await page.waitForFunction(() => window.__app.work.state().sound !== 'loading');
  const s = await T.goTo(20000); void s; const n = (await T.notes()).length; await T.tapAt(4, 20250); await T.tapAt(3, 20050); const now = (await T.notes()).length; await sleep(700); await page.close();
  const d = await open(browser, { context }); await d.page.waitForSelector('#kept .item'); await d.page.locator('#kept .item').tap(); await d.page.waitForSelector('#work.on'); await sleep(300); assert.strictEqual((await d.T.notes()).length, now); void n;
});
run('an edit is on the phone within a second, without leaving the page', {}, async c => {
  const { page, T } = c; await start(c); await sleep(300); await T.tapAt(3, 1200); const t0 = Date.now(); let ms = null;
  while (Date.now() - t0 < 2500 && ms === null) { if (await page.evaluate(async () => (await window.__app.store.list())[0]?.added === 1)) ms = Date.now() - t0; else await sleep(20); }
  assert(ms !== null && ms < 1000, `after ${ms} ms`);
  for (let i = 0; i < 14; i++) await T.tapAt(i % 7, 1700 + 100 * (i % 3), 20);        // tapping without a pause must not put it off
  const lag = await page.evaluate(async () => { const n = window.__log.save.ok; return n; }); assert(lag >= 3, `${lag} writes`);
});
run('storage refused: says so, never claims to have kept anything', {}, async c => {
  await c.context.addInitScript(() => { Object.defineProperty(window, 'indexedDB', { get() { throw new DOMException('no', 'SecurityError'); } }); Object.defineProperty(window, 'localStorage', { get() { throw new DOMException('no', 'SecurityError'); } }); });
  await c.page.reload(); await sleep(200); assert.strictEqual(await c.page.locator('#home [data-unkept]').innerText(), '이 화면을 닫으면 사라짐');
  await start(c); await c.T.tapAt(3, 1200); await sleep(1200); assert.strictEqual(await c.page.locator('#badges [data-unkept]').innerText(), '이 화면을 닫으면 사라짐');
  await c.page.locator('#work [data-report]').tap(); const t = await c.page.locator('#reportText').inputValue(); assert.match(t, /storage refused · writes 0 ok/);
  await sleep(420); await c.page.locator('#reportClose').tap(); await sleep(420); await c.page.locator('#workBack').tap(); await sleep(420); await c.page.locator('#listBack').tap(); await sleep(420);
  assert.strictEqual(await c.page.locator('#kept .item').count(), 1, 'the way back to what is only here'); await c.page.locator('#kept .open').tap(); await c.page.waitForSelector('#list.on'); await sleep(420); await openChart(c.page); assert((await c.T.notes()).includes('3:1200'));
});
run('storage that breaks later (full) says so too', {}, async c => {
  await start(c); await sleep(200); await c.page.evaluate(() => { IDBObjectStore.prototype.put = () => { throw new DOMException('full', 'QuotaExceededError'); }; });
  await c.T.tapAt(3, 1200); await sleep(1200); assert.strictEqual(await c.page.locator('#badges [data-unkept]').innerText(), '이 화면을 닫으면 사라짐');
});

run('the report has facts but no names; the copy button never claims to have copied', { host: 'saves' }, async c => {
  const { page, T } = c; await start(c); await T.tapAt(3, 1200); await T.tapEl('#play'); await page.waitForSelector('#work.play'); await sleep(900); await T.tapEl('#stopBack'); await exportNow(page); await page.locator('#sheetClose').tap();
  await page.locator('#work [data-report]').tap(); const t = await page.locator('#reportText').inputValue();
  for (const s of ['made-up', 'Made Up', '지어낸', 'Nobody', 'somebody', 'Hard', 'song.mp3', 'one two']) assert(!t.includes(s), `names ${s}`);
  for (const r of [/v14 crlf m3 7K · notes 66/, /decode ok mp3/, /audio running/, /edits \+1/, /export saved \d+ B/, /Chrome \d+/, /errors 0/]) assert.match(t, r);
  await page.locator('#reportCopy').tap(); await sleep(150); assert.strictEqual(await page.locator('#reportCopy').innerText(), '복사 시도함');
  assert(await page.evaluate(() => { const b = document.getElementById('reportText'); return b.selectionStart === 0 && b.selectionEnd === b.value.length; }));
  console.log(t.replace(/^/gm, '       | '));
});

run('sandboxed frame: open, edit, play, no storage, no way to save, nothing in the console', { url: 'file://' + path.join(ROOT, 'e2e', 'frame.html') }, async c => {
  const { page, T } = c; await sleep(400); const f = page.frames().find(x => x.url().endsWith('dist/index.html'));
  await f.setInputFiles('#file', { name: 'x.osz', mimeType: '', buffer: Buffer.from(set.bytes) }); await f.waitForSelector('#list.on');
  await f.locator('#charts .item').first().tap(); await f.waitForSelector('#work.on'); await f.waitForFunction(() => window.__app.work.state().sound !== 'loading');
  const tapAt = async (l, t) => { const s = await f.evaluate(() => window.__app.work.state()); await T.tap(s.G.left + (l + .5) * s.G.laneW, 40 + s.G.top + s.G.lineY - (t - s.time) * s.ppb / s.beat + 5); await sleep(40); };
  await tapAt(2, 1200); await tapAt(5, 1300); const n = await f.evaluate(() => window.__app.work.cur.open.chart.notes.size); assert.strictEqual(n, OBJECTS.length + 2);
  assert.strictEqual(await f.locator('#badges [data-unkept]').innerText(), '이 화면을 닫으면 사라짐');
  await f.locator('#play').tap(); await f.waitForSelector('#work.play'); await sleep(700); const s = await f.evaluate(() => [window.__app.work.state().time, window.__log.audio.state]); assert(s[0] > 1300); assert.strictEqual(s[1], 'running'); await f.locator('#stopBack').tap();
  await f.locator('#workExport').tap(); await sleep(500); assert.strictEqual(await f.locator('#sheetState').innerText(), '이 화면에서는 저장할 수 없음'); await f.locator('#sheetClose').tap();
  await f.locator('#work [data-report]').tap(); await f.locator('#reportCopy').tap(); await sleep(200);
});

run('where the first click of a song lands after decoding (mp3, ogg, wav)', {}, async c => {
  const wav = clickWav([1000, 3000], 5), out = [];
  for (const [type, b] of [['wav', wav], ['ogg', packed(wav, 'ogg')], ['mp3', packed(wav, 'mp3')]]) {
    out.push(`${type} ${await c.page.evaluate(async a => { const x = new OfflineAudioContext(1, 44100, 44100), d = (await x.decodeAudioData(Uint8Array.from(a).buffer)).getChannelData(0); let top = 0, at = 0; for (let i = 0; i < d.length / 2; i++) if (Math.abs(d[i]) > top) { top = Math.abs(d[i]); at = i; } let i = at; while (i > 0 && Math.abs(d[i - 1]) > top * 0.05 || Math.abs(d[i - 8]) > top * 0.05) i--; return (i / 44.1).toFixed(2); }, [...b])} ms`);
  }
  console.log('       clicks at 1000 ms decode to: ' + out.join(', '));
});

await pool(jobs, 4);
await browser.close(); await closeCore(); finish();
const html = readFileSync(path.join(ROOT, 'dist', 'index.html'), 'utf8'); if (/osu!/.test(html.match(/<title>.*<\/title>/)[0])) process.exitCode = 1;
