// The background pictures of a song: which one, how it lands on the cover, what is kept with the record, and older records. Usage: node e2e/pictures.mjs [part of a name]
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import http from 'node:http';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { closeCore, core, OBJECTS, ROOT, sampleOsz, TIMING } from './fixtures.mjs';
import { assert, chromium, finish, open, openFile, PAGE, pool, sleep, test } from './lib.mjs';

/** The last build that kept no covers, as it was released: index.html of the repository is a newer one after the next release. */
const temp = mkdtempSync(path.join(tmpdir(), 'pictures-')), BEFORE = path.join(temp, 'before.html');
writeFileSync(BEFORE, execFileSync('git', ['show', 'dfc6d6a:index.html'], { cwd: ROOT, maxBuffer: 1e8 }));

const browser = await chromium.launch();
const { zip, fixtures: f } = await core();
const jobs = [];
const run = (name, fn) => jobs.push(() => test(name, async () => {
  const c = await open(browser);
  await fn(c);
  assert.deepStrictEqual(c.errors, [], 'console errors'); assert.deepStrictEqual(c.requests, [], 'network requests');
  await c.context.close();
}));

/** Made up in the browser: the left half in one colour, the right half in another. */
const maker = await browser.newPage();
const paint = async (type, width, height, [left, right] = ['#ff0000', '#0000ff']) => Buffer.from((await maker.evaluate(async ([type, width, height, left, right]) => {
  const c = document.createElement('canvas'); c.width = width; c.height = height; const x = c.getContext('2d');
  x.fillStyle = left; x.fillRect(0, 0, width / 2, height); x.fillStyle = right; x.fillRect(width / 2, 0, width / 2, height); return c.toDataURL(`image/${type}`, 0.95);
}, [type, width, height, left, right])).split(',')[1], 'base64');
/** So many little fields that its cover takes up room. */
const noisy = Buffer.from(await maker.evaluate(() => { const c = document.createElement('canvas'); c.width = 1600; c.height = 900; const x = c.getContext('2d'); let s = 1; const r = n => ((s = s * 16807 % 2147483647) / 2147483647) * n; for (let i = 0; i < 4000; i++) { x.fillStyle = `hsl(${r(360)} 70% ${r(70)}%)`; x.fillRect(r(1600), r(900), r(90), r(60)); } return c.toDataURL('image/jpeg', .9).split(',')[1]; }), 'base64');
/** Exif that says: turn it by 90 degrees. */
const turned = jpg => Buffer.concat([jpg.subarray(0, 2), Buffer.from('ffe1002245786966000049492a0008000000010012010300010000000600000000000000', 'hex'), jpg.subarray(2)]);
const [jpg, png, webp] = await Promise.all([paint('jpeg', 1920, 1080), paint('png', 1280, 720, ['#00ff00', '#ffff00']), paint('webp', 800, 1200, ['#ffffff', '#000000'])]);

const osu = (difficulty, events) => f.utf8(f.sampleOsu({ timing: TIMING, objects: OBJECTS.slice(0, 9), difficulty }).replace('0,0,"bg.jpg",0,0', () => events));
/** { difficulty: its line in [Events] } and the files */
const pack = (charts, files, name = 'made-up.osz') => ({ name, mimeType: 'application/octet-stream', buffer: Buffer.from(zip.writeZip(null, new Map(), [
  ...Object.entries(charts).map(([d, events], i) => ({ name: `${i}.osu`, data: osu(d, events) })), ...Object.entries(files).map(([name, data]) => ({ name, data: new Uint8Array(data) }))])) });
const take = async (page, file) => { await page.setInputFiles('#file', file); await page.waitForSelector('#list.on'); };
const home = async page => { await sleep(420); await page.locator('#listBack').tap(); await page.waitForSelector('#home.on'); await sleep(420); };
const small = page => page.evaluate(async () => (await window.__app.pictures.made)?.small ?? null);
/** What is on the cover: state, size, and the colours at the left and right edge of what is shown. */
const show = page => page.evaluate(async () => {
  await window.__app.pictures.made; const { canvas: c } = window.__app.pictures.sharp, { width, height } = c; if (!width) return [c.dataset.picture];
  const d = c.getContext('2d').getImageData(0, height >> 1, width, 1).data, near = i => [0, 1, 2].map(k => Math.round(d[i * 4 + k] / 51)).join('');
  return [c.dataset.picture, `${width}x${height}`, near(2), near(width - 3)];
});
const imageSize = (page, url) => page.evaluate(async url => { const i = new Image(); i.src = url; await i.decode(); return `${i.width}x${i.height}`; }, url);
const stored = page => page.evaluate(async () => { const t = window.__app.store.db.transaction(['files', 'sessions']), all = r => new Promise(k => { r.onsuccess = () => k(r.result); }); const [files, records] = await Promise.all([all(t.objectStore('files').getAllKeys()), all(t.objectStore('sessions').getAll())]); return { files, records: records.map(({ charts, made, ...r }) => r) }; });
const pictures = async page => [...await page.evaluate(async () => [...await window.__app.store.pictures()])];
/** [key, type, size, edges] of each kept cover */
const covers = page => page.evaluate(async () => { const t = window.__app.store.db.transaction('files').objectStore('files'), all = r => new Promise(k => { r.onsuccess = () => k(r.result); }), q = IDBKeyRange.bound('cover/', 'cover/~'); const [keys, blobs] = await Promise.all([all(t.getAllKeys(q)), all(t.getAll(q))]); return Promise.all(keys.map(async (k, i) => { const b = await createImageBitmap(new Blob([blobs[i]])); return [k, blobs[i] instanceof ArrayBuffer && new Uint8Array(blobs[i])[0] === 0xff ? 'jpeg' : 'else', `${b.width}x${b.height}`]; })); });
const until = async (what, ms = 4000) => { const t0 = Date.now(); for (;;) { const v = await what(); if (v) return v; if (Date.now() - t0 > ms) throw new Error('not in time: ' + what); await sleep(30); } };
const kept = page => until(async () => (await pictures(page)).length > 0 && pictures(page));

run('the set takes the first that can be shown; of each the part that fits a cover', async ({ page }) => {
  const files = { 'no.jpg': Buffer.from('no picture at all'), 'film.mp4': Buffer.from('nor this'), 'sb/wide.png': png, 'photo.jpg': turned(jpg), 'tall.webp': webp };
  await take(page, pack({ Broken: '0,0,"no.jpg",0,0', Film: 'Video,0,"film.mp4"', Wide: '0,0,"SB\\Wide.PNG",0,0', Photo: '0,0,"photo.jpg",0,0' }, files));
  const url = await small(page); assert.match(url, /^data:image\/jpeg;base64,/); assert.strictEqual(await imageSize(page, url), '640x360'); assert.deepStrictEqual(await show(page), ['here', '1080x608', '050', '550']);
  await home(page); await take(page, pack({ Photo: '0,0,"photo.jpg",0,0', Gone: '0,0,"gone.jpg",0,0' }, files, '2.osz')); assert.deepStrictEqual(await show(page), ['here', '1080x608', '500', '005']);
  await home(page); await take(page, pack({ Tall: 'Video,0,"film.mp4"\r\n0,0,tall.webp,0,0' }, files, '3.osz')); assert.deepStrictEqual(await show(page), ['here', '800x640', '555', '000']);
  assert.strictEqual(await page.evaluate(() => window.__log.errors.length), 0);
});
run('broken, cut off, absurdly large, and more than the archive said: none, and nothing else happens', async ({ page }) => {
  const huge = Buffer.from(png); huge.writeUInt32BE(12_000, 16); huge.writeUInt32BE(12_000, 20);
  const liar = Buffer.from(pack({ A: '0,0,"a.png",0,0' }, { 'a.png': Buffer.concat([png, Buffer.alloc(200_000)]) }).buffer);
  for (let at = liar.length - 60; at > 0; at--) if (liar.readUInt32LE(at) === 0x02014b50 && liar.toString('latin1', at + 46, at + 51) === 'a.png') { liar.writeUInt32LE(5000, at + 24); break; }
  for (const [name, file] of Object.entries({ cut: pack({ A: '0,0,"a.jpg",0,0' }, { 'a.jpg': jpg.subarray(0, 3000) }), empty: pack({ A: '0,0,"a.jpg",0,0' }, { 'a.jpg': Buffer.alloc(0) }), huge: pack({ A: '0,0,"a.png",0,0' }, { 'a.png': huge }), liar: { name: 'x.osz', mimeType: '', buffer: liar }, none: pack({ A: '//none' }, {}) })) {
    await take(page, file); assert.deepStrictEqual([await small(page), await show(page)], [null, ['none']], name);
    await home(page);
  }
  assert.deepStrictEqual(await page.evaluate(() => [window.__log.errors, window.__app.store.works, window.__app.keeper.ok]), [[], true, true]); assert.deepStrictEqual(await pictures(page), []);
});
run('another song: the cover is empty at once, no picture of the one before comes late, no object URLs, export is the same file', async c => {
  const { page } = c, first = pack({ A: '0,0,"a.jpg",0,0' }, { 'a.jpg': jpg }), second = pack({ A: '0,0,"a.png",0,0' }, { 'a.png': png }, 'second.osz');
  await page.evaluate(() => { window.__urls = 0; const real = URL.createObjectURL; URL.createObjectURL = b => { window.__urls++; return real.call(URL, b); }; window.__closed = 0; window.__made = 0; const make = window.createImageBitmap; window.createImageBitmap = async (...a) => { await window.__wait; const b = await make(...a); window.__made++; return b; }; const close = ImageBitmap.prototype.close; ImageBitmap.prototype.close = function () { window.__closed++; close.call(this); }; });
  await take(page, first); assert.deepStrictEqual((await show(page))[1], '1080x608');
  assert(await page.evaluate(b64 => { const s = window.__app.song, out = s.export(); return out === s.bytes && btoa(Array.from(out.subarray(0, 3000), x => String.fromCharCode(x)).join('')) === b64; }, first.buffer.subarray(0, 3000).toString('base64')));
  await home(page); await page.evaluate(() => { window.__wait = new Promise(r => { window.__go = r; }); }); await take(page, first); await sleep(100); await page.evaluate(() => { window.__late = window.__app.pictures.made; }); await home(page); await take(page, second);
  const now = () => page.evaluate(() => { const c = window.__app.pictures.sharp.canvas; return [c.width, c.dataset.picture ?? '', window.__app.picture.style.backgroundImage]; }); assert.deepStrictEqual(await now(), [0, '', ''], 'nothing of the song before');
  await page.evaluate(async () => { window.__go(); await window.__late; }); assert.deepStrictEqual(await show(page), ['here', '1080x608', '050', '550']); await sleep(300);
  assert.deepStrictEqual(await page.evaluate(() => [window.__urls, window.__made - window.__closed]), [0, 0]);
});
run('opening one song after another: one picture is decoded at a time, and none of a song that is not open any more', async ({ page }) => {
  const files = Array.from({ length: 6 }, (_, i) => [...pack({ A: `0,0,"${i}.jpg",0,0` }, { [`${i}.jpg`]: i % 2 ? jpg : png }, `${i}.osz`).buffer]);
  const [all, most, state] = await page.evaluate(async files => {
    const app = window.__app, make = window.createImageBitmap; let [now, most, all] = [0, 0, 0];
    window.createImageBitmap = async (...a) => { all++; most = Math.max(most, ++now); await new Promise(r => setTimeout(r, 60)); try { return await make(...a); } finally { now--; } };
    const input = document.getElementById('file'); for (const [i, f] of files.entries()) { const d = new DataTransfer(); d.items.add(new File([new Uint8Array(f)], `${i}.osz`)); input.files = d.files; input.dispatchEvent(new Event('change')); while (app.busy || app.song?.name !== `${i}.osz`) await new Promise(r => setTimeout(r, 1)); }
    await app.pictures.made; return [all, most, app.pictures.sharp.canvas.dataset.picture];
  }, files); assert.strictEqual(most, 1); assert(all <= 4, `${all} of 6`); assert.strictEqual(state, 'here');
});
run('the song is on the screen before its picture', async ({ page }) => {
  await page.evaluate(() => { const make = window.createImageBitmap; window.createImageBitmap = async (...a) => { await new Promise(r => { window.__go = r; }); return make(...a); }; });
  await take(page, pack({ A: '0,0,"a.jpg",0,0' }, { 'a.jpg': jpg })); await page.locator('#charts .item').first().tap(); await page.waitForSelector('#work.on'); await until(() => page.evaluate(() => !!window.__go));
  assert.deepStrictEqual(await pictures(page), []); await page.evaluate(() => { window.createImageBitmap = createImageBitmap; window.__go(); }); await kept(page);
});
run('kept once beside the record, not with every edit; the names go with the edits; the practice song has none', async c => {
  const { page, context } = c;
  await page.evaluate(() => { window.__puts = []; const put = IDBObjectStore.prototype.put; IDBObjectStore.prototype.put = function (v, k) { window.__puts.push([this.name, k ?? v.key, typeof v === 'string' ? v.length : v instanceof Blob ? 'file' : JSON.stringify(v).includes('data:image')]); return put.call(this, v, k); }; });
  await take(page, pack({ A: '0,0,"a.jpg",0,0' }, { 'a.jpg': jpg })); const [[key, url]] = await kept(page); assert.strictEqual(url, await small(page)); await until(async () => (await covers(page)).length); assert.deepStrictEqual(await covers(page), [[`cover/${key}`, 'jpeg', '1080x608']]);
  assert.deepStrictEqual((await page.evaluate(() => window.__puts)).map(p => [p[0], p[1]]), [['files', key], ['sessions', key], ['files', `picture/${key}`], ['files', `cover/${key}`]]);
  for (const v of [7, 6.5, 6]) { await page.evaluate(v => { const { song, keeper } = window.__app; song.settings(0).set('od', v); if (v === 6) song.info.set('titleUnicode', '새 제목'); keeper.edited(); }, v); await sleep(600); }
  const later = (await page.evaluate(() => window.__puts)).slice(4); assert(later.length >= 3); for (const p of later) assert.deepStrictEqual(p, ['sessions', key, false]);
  await page.evaluate(() => { const { song, keeper } = window.__app; song.settings(0).set('od', 5); keeper.edited(); dispatchEvent(new Event('pagehide')); });
  const spare = await page.evaluate(() => Object.entries(localStorage).filter(([k]) => /spare/.test(k)).map(([k, v]) => [k, v.length, v.includes('data:image')])); assert.strictEqual(spare.length, 1); assert(spare[0][1] < 2000 && !spare[0][2], JSON.stringify(spare));
  const d = await open(browser, { context }); await d.page.waitForSelector('#kept .item'); const list = await d.page.evaluate(async () => (await window.__app.store.list()).map(k => [k.key, k.format, k.title, k.artist, k.settings[0].od]));
  assert.deepStrictEqual(list, [[key, 3, '새 제목', '아무개', 5]]); assert.deepStrictEqual(await pictures(d.page), [[key, url]], 'without opening the file');
  await d.page.locator('#demo').tap(); await d.page.waitForSelector('#work.on'); assert.strictEqual(await small(d.page), null); await d.page.evaluate(() => { const { song, keeper } = window.__app; song.settings(0).set('od', 9.1); keeper.edited(); });
  await until(async () => (await stored(d.page)).records.length === 2); await sleep(200); assert.strictEqual((await pictures(d.page)).length, 1); assert.strictEqual((await stored(d.page)).records.find(r => r.key !== key).title, '연습곡'); assert.deepStrictEqual(d.errors, []);
});
/** The storage as an earlier build left it: format 1 or 2, a record of a later build, a picture whose song that build dropped. */
const older = (page, format, bytes) => page.evaluate(async ([format, b64]) => {
  const db = await window.__app.store.opening, bytes = Uint8Array.from(atob(b64), c => c.charCodeAt(0)), t = db.transaction(['files', 'sessions'], 'readwrite');
  const base = { key: 'old', name: 'made-up.osz', size: bytes.length, openedAt: 5, editedAt: 10, added: 0, removed: 0, at: null, charts: [], by: 'other', on: 3 };
  t.objectStore('files').put(new Blob([bytes]), 'old'); t.objectStore('sessions').put({ ...base, format, ...(format > 1 && { settings: [{ index: 0, od: 7.7 }], info: { artistUnicode: '바꾼 이름' }, made: [], place: null })});
  t.objectStore('files').put('data:image/jpeg;base64,', 'picture/dropped'); t.objectStore('files').put(new Blob([]), 'cover/dropped'); await new Promise(r => { t.oncomplete = r; });
}, [format, bytes.toString('base64')]);
for (const format of [1, 2]) run(`a record of format ${format} opens unharmed and gets its names and pictures then, not its edits anew`, async ({ page }) => {
  const file = pack({ A: '0,0,"a.jpg",0,0' }, { 'a.jpg': jpg }); await older(page, format, file.buffer); await page.reload(); await page.waitForSelector('#kept .item');
  assert.deepStrictEqual(await page.evaluate(async () => (await window.__app.store.list()).map(k => [k.key, k.title, k.artist])), [['old', '', '']]); assert.strictEqual((await stored(page)).records[0].format, format, 'reading writes nothing');
  await page.locator('#kept .item').tap(); await page.waitForSelector('#list.on'); await until(async () => (await pictures(page)).some(([k]) => k === 'old')); const { records: [r] } = await stored(page);
  assert.deepStrictEqual([r.format, r.title, r.artist, r.editedAt, r.by, r.on, r.openedAt], [3, '지어낸 곡', format === 1 ? '아무개' : '바꾼 이름', 10, 'other', 3, 5]);
  assert.strictEqual(await page.evaluate(() => window.__app.song.settings(0).get('od').value), format === 1 ? 8 : 7.7);
  // the next opened file sweeps up the picture without a song
  await home(page); await take(page, pack({ B: '//none' }, {}, 'b.osz')); await until(async () => (await stored(page)).records.length === 2); assert.deepStrictEqual((await stored(page)).files.filter(k => /^(picture|cover)/.test(k)), ['cover/old', 'picture/old']);
});
run('what the build before the covers has kept opens here with its edits, gets its cover then, and opens there again', async ({ context }) => {
  const released = 'file://' + BEFORE, file = pack({ A: '0,0,"a.jpg",0,0', B: '//none' }, { 'a.jpg': jpg }), a = await open(browser, { context, url: released });
  await take(a.page, file); await until(async () => (await pictures(a.page)).length); await a.page.evaluate(() => { const { song, keeper } = window.__app; song.settings(0).set('od', 7.7); song.info.set('titleUnicode', '바꾼 제목'); keeper.edited(); }); await a.page.waitForTimeout(900);
  await a.page.locator('#charts .item').first().locator('.open').tap(); await a.page.waitForSelector('#work.on'); await sleep(500); const before0 = (await a.T.notes()).length; await a.T.tapAt(3, 1200); await sleep(200); const notes = (await a.T.notes()).length; assert.strictEqual(notes, before0 + 1); await a.page.evaluate(() => window.__app.keeper.flush()); await a.page.close({ runBeforeUnload: false });
  const b = await open(browser, { context }); await b.page.waitForSelector('#kept .pic[style*=url]'); assert.match(await b.page.locator('#kept .item').innerText(), /^바꾼 제목\s+아무개/); assert.match(await b.page.locator('#kept .pic').getAttribute('style'), /data:image\/jpeg/, 'the small one until then'); const before = await stored(b.page);
  await b.page.locator('#kept .item').tap(); await b.page.waitForFunction(() => window.__app.song); await until(async () => (await covers(b.page)).length === 1 || (await stored(b.page)).files.some(k => /^cover/.test(k))); assert.strictEqual(await b.page.evaluate(() => window.__app.song.settings(0).get('od').value), 7.7); assert.strictEqual(await b.page.evaluate(() => window.__app.song.notesOf(0).length), notes);
  const after = await stored(b.page); assert.deepStrictEqual(after.files.filter(k => !/^cover/.test(k)), before.files); assert.deepStrictEqual(after.records.map(r => [r.format, r.key, r.editedAt, r.settings]), before.records.map(r => [r.format, r.key, r.editedAt, r.settings])); await b.page.evaluate(() => { const { song, keeper } = window.__app; song.settings(0).set('od', 6.6); keeper.edited(); }); await sleep(900); await b.page.close({ runBeforeUnload: false });
  const d = await open(browser, { context, url: released }); await d.page.waitForSelector('#kept .item'); await d.page.locator('#kept .item').first().locator('button').first().tap(); await d.page.waitForFunction(() => window.__app.song); assert.strictEqual(await d.page.evaluate(() => window.__app.song.settings(0).get('od').value), 6.6); for (const c of [a, b, d]) assert.deepStrictEqual(c.errors, []);
});
run('the spare copy of an earlier build is still read; what a later build has written stays as it is', async ({ page }) => {
  const file = pack({ A: '0,0,"a.jpg",0,0' }, { 'a.jpg': jpg }); await older(page, 2, file.buffer); await page.evaluate(async () => {
    localStorage.setItem('chart7-file-trial-spare', JSON.stringify({ format: 2, key: 'old', name: 'made-up.osz', size: 1, openedAt: 5, editedAt: 20, added: 0, removed: 0, at: null, charts: [], settings: [{ index: 0, od: 9.9 }], info: {}, made: [], place: null, by: 'other', on: 3 }));
    localStorage.setItem('chart7-file-trial-spare-3', JSON.stringify({ format: 4, key: 'old', editedAt: 30 }));
    const t = window.__app.store.db.transaction(['sessions'], 'readwrite'); t.objectStore('sessions').put({ key: 'later', format: 4, name: 'x' }); await new Promise(r => { t.oncomplete = r; }); });
  await page.reload(); await page.waitForSelector('#kept .item'); assert.deepStrictEqual(await page.evaluate(async () => (await window.__app.store.list()).map(k => [k.key, k.settings[0].od])), [['old', 9.9]]);
  assert.deepStrictEqual(await page.evaluate(() => ['chart7-file-trial-spare', 'chart7-file-trial-spare-3'].map(k => localStorage.getItem(k) !== null)), [false, true]);
  await page.locator('#kept .item').tap(); await page.waitForSelector('#list.on'); await until(async () => (await pictures(page)).some(([k]) => k === 'old')); assert.deepStrictEqual((await stored(page)).records.find(r => r.key === 'later'), { key: 'later', format: 4, name: 'x' });
});
run('two pages on one song: both records have the picture', async c => {
  const { page, context } = c; await take(page, pack({ A: '0,0,"a.jpg",0,0' }, { 'a.jpg': jpg })); const [[, url]] = await kept(page); const od = (p, v) => p.evaluate(v => { const { song, keeper } = window.__app; song.settings(0).set('od', v); keeper.edited(); }, v);
  const d = await open(browser, { context }); await d.page.waitForSelector('#kept .item'); await d.page.locator('#kept .item').tap(); await d.page.waitForSelector('#list.on'); await small(d.page); await od(d.page, 3); await sleep(600); await od(page, 4); await sleep(600);
  assert.deepStrictEqual((await stored(page)).records.map(r => [r.settings[0].od, r.title]).sort(), [[3, '지어낸 곡'], [4, '지어낸 곡']]); assert.deepStrictEqual((await pictures(page)).map(p => p[1]), [url, url]); assert.strictEqual((await covers(page)).length, 2); assert.deepStrictEqual(d.errors, []);
});
run('the kept cover is shown when a song is opened again, and the one in the file is left alone; a broken one is replaced by that, in the storage too', async ({ page }) => {
  const file = pack({ A: '0,0,"a.jpg",0,0' }, { 'a.jpg': jpg }); await take(page, file); await until(async () => (await covers(page)).length); await page.reload(); await page.waitForSelector('#kept .pic canvas[data-picture=here]');
  const sharp = () => page.evaluate(() => { const c = document.querySelector('#kept .pic canvas'); return [c.width, c.height]; }); assert.deepStrictEqual(await sharp(), [1080, 608], 'on the first screen too');
  const sizes = () => page.evaluate(() => { const make = window.createImageBitmap; window.__from = []; window.createImageBitmap = (b, ...a) => { window.__from.push(a.length); return make(b, ...a); }; }); await sizes();
  await page.locator('#kept .item').tap(); await page.waitForSelector('#list.on'); assert.match(await page.evaluate(() => window.__app.picture.style.backgroundImage), /^url\("data:image\/jpeg/, 'the small one at once'); assert.deepStrictEqual(await show(page), ['here', '1080x608', '500', '005']); assert.deepStrictEqual(await page.evaluate(() => window.__from), [0]); assert.match(await page.evaluate(() => window.__log.picture), /^kept/);
  await page.evaluate(async () => { const t = window.__app.store.db.transaction('files', 'readwrite'), { key } = window.__app.song; t.objectStore('files').put(new TextEncoder().encode('broken').buffer, `cover/${key}`); await new Promise(r => { t.oncomplete = r; }); }); await page.reload(); await page.waitForSelector('#kept .pic[style*=url]'); await page.waitForSelector('#kept canvas[data-picture=none]', { state: 'attached' }); assert(!await page.locator('#kept canvas').isVisible(), 'the small one shows');
  await page.locator('#kept .item').tap(); await page.waitForSelector('#list.on'); assert.deepStrictEqual(await show(page), ['here', '1080x608', '500', '005']);
  await until(async () => (await covers(page).catch(() => []))[0]?.[2] === '1080x608'); await page.reload(); await page.waitForSelector('#kept .pic canvas[data-picture=here]');
});
run('a full storage: the covers make room for edits, and nothing else goes', async c => {
  const { page } = c; for (const n of [1, 2]) { await take(page, pack({ A: '0,0,"a.jpg",0,0' }, { 'a.jpg': jpg }, `${n}.osz`)); await until(async () => (await covers(page)).length === n); await home(page); }
  await page.evaluate(() => { const real = IDBObjectStore.prototype.put, { db } = window.__app.store; window.__full = true; const gone = IDBObjectStore.prototype.delete; IDBObjectStore.prototype.delete = function (k) { if (k instanceof IDBKeyRange) window.__full = false; return gone.call(this, k); }; IDBObjectStore.prototype.put = function (v, k) { if (window.__full) throw new DOMException('full', 'QuotaExceededError'); return real.call(this, v, k); }; });
  const before = await stored(page); await page.evaluate(() => { const { song, keeper } = window.__app; song.settings(0).set('od', 3); keeper.edited(); }); await sleep(900);
  const after = await stored(page); assert.deepStrictEqual(after.files, before.files.filter(k => !/^cover/.test(k))); assert.deepStrictEqual(after.records.map(r => r.settings[0]?.od ?? null).sort(), [3, null]); assert.deepStrictEqual(await page.evaluate(() => [window.__app.keeper.ok, [...document.querySelectorAll('[data-unkept]')].map(e => e.textContent).join('')]), [true, '']);
  // still full after that: as before, it says so and tries again with the next edit
  await page.evaluate(() => { window.__full = true; const { song, keeper } = window.__app; song.settings(0).set('od', 4); keeper.edited(); }); await sleep(900); assert.deepStrictEqual(await page.evaluate(() => [window.__app.keeper.ok, document.querySelector('#list [data-unkept]').textContent !== '']), [false, true]); await page.evaluate(() => { window.__full = false; const { song, keeper } = window.__app; song.settings(0).set('od', 5); keeper.edited(); }); await sleep(900); assert(await page.evaluate(() => window.__app.keeper.ok));
});
/** The real thing: a profile on the disk, and a browser that counts. The `quota` has to be said before the first write. */
const fill = async (build, quota) => {
  const server = http.createServer((q, s) => { s.setHeader('content-type', 'text/html; charset=utf-8'); s.end(q.url === '/' ? readFileSync(build) : ''); }); await new Promise(r => server.listen(0, '127.0.0.1', r)); const url = `http://127.0.0.1:${server.address().port}/`, dir = mkdtempSync(path.join(temp, 'profile-'));
  const context = await chromium.launchPersistentContext(dir, { viewport: { width: 384, height: 722 }, hasTouch: true, isMobile: true });
  try {
    const { page, cdp } = await open(browser, { context, url }); await cdp.send('Storage.overrideQuotaForOrigin', { origin: new URL(url).origin, quotaSize: quota }); const out = [];
    for (const n of [1, 2, 3]) { await take(page, pack({ A: '0,0,"a.jpg",0,0' }, { 'a.jpg': noisy }, `${n}.osz`)); await small(page); await sleep(700); out.push((await covers(page)).length); if (n < 3) await home(page); }
    await page.evaluate(() => { const { song, keeper } = window.__app; song.settings(0).set('od', 3); keeper.edited(); }); await sleep(900); const ok = await page.evaluate(() => window.__app.keeper.ok && window.__app.store.works); await page.reload(); await page.waitForSelector('#kept .item');
    return { ok, covers: out, used: (await cdp.send('Storage.getUsageAndQuota', { origin: new URL(url).origin })).usage, records: (await stored(page)).records.map(r => [r.name, r.settings[0]?.od ?? null]).sort() };
  } finally { await context.close(); server.close(); }
};
run('a storage that is really full: what the build before the covers could keep is kept here too', async () => {
  const all = [['1.osz', null], ['2.osz', null], ['3.osz', 3]], { used } = await fill(BEFORE, 1e8), quota = Math.round(used * 1.03);
  const old = await fill(BEFORE, quota); assert.deepStrictEqual([old.ok, old.records], [true, all], 'there was room before');
  const now = await fill(PAGE.slice(7), quota); assert.deepStrictEqual([now.ok, now.records], [true, all]); assert(now.covers[1] > now.covers[2], `the covers had to go: ${now.covers}`);
});
run('no room for the picture: the song and its edits still count as kept', async c => {
  const { page } = c; await page.evaluate(() => { const put = IDBObjectStore.prototype.put; IDBObjectStore.prototype.put = function (v, k) { if (typeof v === 'string' || /^cover/.test(k)) throw new DOMException('full', 'QuotaExceededError'); return put.call(this, v, k); }; });
  await take(page, pack({ A: '0,0,"a.jpg",0,0' }, { 'a.jpg': jpg })); await small(page); await sleep(300); await page.evaluate(() => { const { song, keeper } = window.__app; song.settings(0).set('od', 3); keeper.edited(); }); await sleep(700);
  assert.deepStrictEqual(await page.evaluate(() => [window.__app.keeper.ok, window.__app.store.works, [...document.querySelectorAll('[data-unkept]')].map(e => e.textContent).join('')]), [true, true, '']); const { files, records } = await stored(page); assert.deepStrictEqual([files.length, records[0].settings[0].od], [1, 3]);
});
run('a set with random bytes for a picture is opened like any other', async ({ page }) => { const s = await sampleOsz(); await openFile(page, s.path); assert.strictEqual(await small(page), null); assert.strictEqual(await page.evaluate(() => window.__log.errors.length), 0); });

await pool(jobs, 3);
await browser.close(); await closeCore(); rmSync(temp, { recursive: true, force: true }); finish();
