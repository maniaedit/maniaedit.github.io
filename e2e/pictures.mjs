// The background pictures of a song: which one, how it lands on a canvas, what is kept with the record, and older records. Usage: node e2e/pictures.mjs [part of a name]
import { closeCore, core, OBJECTS, sampleOsz, TIMING } from './fixtures.mjs';
import { assert, chromium, finish, open, openFile, pool, sleep, test } from './lib.mjs';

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
/** Exif that says: turn it by 90 degrees. */
const turned = jpg => Buffer.concat([jpg.subarray(0, 2), Buffer.from('ffe1002245786966000049492a0008000000010012010300010000000600000000000000', 'hex'), jpg.subarray(2)]);
const [jpg, png, webp] = await Promise.all([paint('jpeg', 1920, 1080), paint('png', 1280, 720, ['#00ff00', '#ffff00']), paint('webp', 800, 1200, ['#ffffff', '#000000'])]);

const osu = (difficulty, events) => f.utf8(f.sampleOsu({ timing: TIMING, objects: OBJECTS.slice(0, 9), difficulty }).replace('0,0,"bg.jpg",0,0', () => events));
/** { difficulty: its line in [Events] } and the files */
const pack = (charts, files, name = 'made-up.osz') => ({ name, mimeType: 'application/octet-stream', buffer: Buffer.from(zip.writeZip(null, new Map(), [
  ...Object.entries(charts).map(([d, events], i) => ({ name: `${i}.osu`, data: osu(d, events) })), ...Object.entries(files).map(([name, data]) => ({ name, data: new Uint8Array(data) }))])) });
const take = async (page, file) => { await page.setInputFiles('#file', file); await page.waitForSelector('#list.on'); };
const home = async page => { await sleep(420); await page.locator('#listBack').tap(); await page.waitForSelector('#home.on'); await sleep(420); };
const small = page => page.evaluate(() => window.__app.pictures.small);
/** What show() makes of a canvas: state, size, and the colours at the left and right edge of what is shown. */
const show = (page, index, id = 'a') => page.evaluate(async ([index, id]) => {
  const c = (window.__canvas ??= {})[id] ??= document.createElement('canvas'); await window.__app.pictures.show(c, index ?? undefined);
  const { width, height } = c; if (!width) return [c.dataset.picture];
  const d = c.getContext('2d').getImageData(0, height >> 1, width, 1).data, near = i => [0, 1, 2].map(k => Math.round(d[i * 4 + k] / 51)).join('');
  return [c.dataset.picture, `${width}x${height}`, near(2), near(width - 3)];
}, [index ?? null, id]);
const imageSize = (page, url) => page.evaluate(async url => { const i = new Image(); i.src = url; await i.decode(); return `${i.width}x${i.height}`; }, url);
const stored = page => page.evaluate(async () => { const t = window.__app.store.db.transaction(['files', 'sessions']), all = r => new Promise(k => { r.onsuccess = () => k(r.result); }); const [files, records] = await Promise.all([all(t.objectStore('files').getAllKeys()), all(t.objectStore('sessions').getAll())]); return { files, records: records.map(({ charts, made, ...r }) => r) }; });
const pictures = async page => [...await page.evaluate(async () => [...await window.__app.store.pictures()])];
const until = async (what, ms = 4000) => { const t0 = Date.now(); for (;;) { const v = await what(); if (v) return v; if (Date.now() - t0 > ms) throw new Error('not in time: ' + what); await sleep(30); } };
const kept = page => until(async () => (await pictures(page)).length > 0 && pictures(page));

run('each difficulty has its own; the set takes the first that can be shown', async ({ page }) => {
  await take(page, pack({ Broken: '0,0,"no.jpg",0,0', Film: 'Video,0,"film.mp4"', Wide: '0,0,"SB\\Wide.PNG",0,0', Photo: '0,0,"photo.jpg",0,0', Tall: 'Video,0,"film.mp4"\r\n0,0,tall.webp,0,0', Gone: '0,0,"gone.jpg",0,0' },
    { 'no.jpg': Buffer.from('no picture at all'), 'film.mp4': Buffer.from('nor this'), 'sb/wide.png': png, 'photo.jpg': turned(jpg), 'tall.webp': webp }));
  const url = await small(page); assert.match(url, /^data:image\/jpeg;base64,/); assert.strictEqual(await imageSize(page, url), '640x360');
  assert.deepStrictEqual(await show(page), ['here', '720x720', '050', '550'], 'the middle square');
  const all = []; for (let i = 0; i < 6; i++) all.push(await show(page, i));
  assert.deepStrictEqual(all, [['none'], ['none'], ['here', '720x720', '050', '550'], ['here', '1080x1080', '500', '005'], ['here', '800x1200', '555', '000'], ['none']]);
  assert.deepStrictEqual(await page.evaluate(async () => { const { pictures } = window.__app, c = document.createElement('canvas'); await Promise.all([pictures.show(c, 3), pictures.show(c, 0), pictures.show(c, 4)]); return [c.width, c.dataset.picture]; }), [800, 'here'], 'the last one asked for counts');
  assert.strictEqual(await page.evaluate(() => window.__log.errors.length), 0);
});
run('broken, cut off, absurdly large, and more than the archive said: none, and nothing else happens', async ({ page }) => {
  const huge = Buffer.from(png); huge.writeUInt32BE(12_000, 16); huge.writeUInt32BE(12_000, 20);
  const liar = Buffer.from(pack({ A: '0,0,"a.png",0,0' }, { 'a.png': Buffer.concat([png, Buffer.alloc(200_000)]) }).buffer);
  for (let at = liar.length - 60; at > 0; at--) if (liar.readUInt32LE(at) === 0x02014b50 && liar.toString('latin1', at + 46, at + 51) === 'a.png') { liar.writeUInt32LE(5000, at + 24); break; }
  for (const [name, file] of Object.entries({ cut: pack({ A: '0,0,"a.jpg",0,0' }, { 'a.jpg': jpg.subarray(0, 3000) }), empty: pack({ A: '0,0,"a.jpg",0,0' }, { 'a.jpg': Buffer.alloc(0) }), huge: pack({ A: '0,0,"a.png",0,0' }, { 'a.png': huge }), liar: { name: 'x.osz', mimeType: '', buffer: liar }, none: pack({ A: '//none' }, {}) })) {
    await take(page, file); assert.deepStrictEqual([await small(page), await show(page), await show(page, 0)], [null, ['none'], ['none']], name);
    await home(page);
  }
  assert.deepStrictEqual(await page.evaluate(() => [window.__log.errors, window.__app.store.works, window.__app.keeper.ok]), [[], true, true]); assert.deepStrictEqual(await pictures(page), []);
});
run('another song: canvases are empty, no picture of the one before comes late, no object URLs, export is the same file', async c => {
  const { page } = c, first = pack({ A: '0,0,"a.jpg",0,0' }, { 'a.jpg': jpg }), second = pack({ A: '0,0,"a.png",0,0' }, { 'a.png': png }, 'second.osz');
  await page.evaluate(() => { window.__urls = 0; const real = URL.createObjectURL; URL.createObjectURL = b => { window.__urls++; return real.call(URL, b); }; window.__closed = 0; window.__made = 0; const make = window.createImageBitmap; window.createImageBitmap = async (...a) => { const b = await make(...a); window.__made++; return b; }; const close = ImageBitmap.prototype.close; ImageBitmap.prototype.close = function () { window.__closed++; close.call(this); }; });
  await take(page, first); assert.deepStrictEqual((await show(page))[1], '1080x1080');
  assert(await page.evaluate(b64 => { const s = window.__app.song, out = s.export(); return out === s.bytes && btoa(Array.from(out.subarray(0, 3000), x => String.fromCharCode(x)).join('')) === b64; }, first.buffer.subarray(0, 3000).toString('base64')));
  await home(page); await page.evaluate(() => { window.__late = window.__app.pictures.show(window.__late_ = document.createElement('canvas'), 0); });
  await take(page, second); assert.deepStrictEqual(await page.evaluate(async () => { await window.__late; const c = window.__canvas.a; return [c.width, c.dataset.picture ?? '', window.__late_.width, window.__late_.dataset.picture ?? '']; }), [0, '', 0, '']);
  assert.deepStrictEqual(await show(page), ['here', '720x720', '050', '550']); await sleep(200);
  assert.deepStrictEqual(await page.evaluate(() => [window.__urls, window.__made - window.__closed]), [0, 0]);
});
run('flipping through many: one is decoded at a time, and none that nobody waits for', async ({ page }) => {
  await take(page, pack(Object.fromEntries(Array.from({ length: 12 }, (_, i) => [`D${i}`, `0,0,"${i}.jpg",0,0`])), Object.fromEntries(Array.from({ length: 12 }, (_, i) => [`${i}.jpg`, i % 2 ? jpg : png])))); await small(page);
  assert.deepStrictEqual(await page.evaluate(async () => {
    const { pictures } = window.__app, c = document.createElement('canvas'), make = window.createImageBitmap; let [now, most, all] = [0, 0, 0];
    window.createImageBitmap = async (...a) => { all++; most = Math.max(most, ++now); try { return await make(...a); } finally { now--; } };
    await Promise.all(Array.from({ length: 12 }, (_, i) => pictures.show(c, i))); const one = [all, most, c.width, c.dataset.picture];
    const three = [0, 1, 2].map(() => document.createElement('canvas')); await Promise.all(three.map((c, i) => pictures.show(c, i))); return [...one, all, most, ...three.map(c => c.width)];
  }), [1, 1, 1080, 'here', 4, 1, 720, 1080, 720]);
});
run('the song is on the screen before its picture', async ({ page }) => {
  await page.evaluate(() => { const make = window.createImageBitmap; window.createImageBitmap = async (...a) => { await new Promise(r => { window.__go = r; }); return make(...a); }; });
  await take(page, pack({ A: '0,0,"a.jpg",0,0' }, { 'a.jpg': jpg })); await page.locator('#charts .item').first().tap(); await page.waitForSelector('#work.on'); await until(() => page.evaluate(() => !!window.__go));
  assert.deepStrictEqual(await pictures(page), []); await page.evaluate(() => { window.createImageBitmap = createImageBitmap; window.__go(); }); await kept(page);
});
run('kept once beside the record, not with every edit; the names go with the edits; the practice song has none', async c => {
  const { page, context } = c;
  await page.evaluate(() => { window.__puts = []; const put = IDBObjectStore.prototype.put; IDBObjectStore.prototype.put = function (v, k) { window.__puts.push([this.name, k ?? v.key, typeof v === 'string' ? v.length : v instanceof Blob ? 'file' : JSON.stringify(v).includes('data:image')]); return put.call(this, v, k); }; });
  await take(page, pack({ A: '0,0,"a.jpg",0,0' }, { 'a.jpg': jpg })); const [[key, url]] = await kept(page); assert.strictEqual(url, await small(page));
  assert.deepStrictEqual((await page.evaluate(() => window.__puts)).map(p => [p[0], p[1]]), [['files', key], ['sessions', key], ['files', `picture/${key}`]]);
  for (const v of [7, 6.5, 6]) { await page.evaluate(v => { const { song, keeper } = window.__app; song.settings(0).set('od', v); if (v === 6) song.info.set('titleUnicode', '새 제목'); keeper.edited(); }, v); await sleep(600); }
  const later = (await page.evaluate(() => window.__puts)).slice(3); assert(later.length >= 3); for (const p of later) assert.deepStrictEqual(p, ['sessions', key, false]);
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
  t.objectStore('files').put('data:image/jpeg;base64,', 'picture/dropped'); await new Promise(r => { t.oncomplete = r; });
}, [format, bytes.toString('base64')]);
for (const format of [1, 2]) run(`a record of format ${format} opens unharmed and gets its names and picture then, not its edits anew`, async ({ page }) => {
  const file = pack({ A: '0,0,"a.jpg",0,0' }, { 'a.jpg': jpg }); await older(page, format, file.buffer); await page.reload(); await page.waitForSelector('#kept .item');
  assert.deepStrictEqual(await page.evaluate(async () => (await window.__app.store.list()).map(k => [k.key, k.title, k.artist])), [['old', '', '']]); assert.strictEqual((await stored(page)).records[0].format, format, 'reading writes nothing');
  await page.locator('#kept .item').tap(); await page.waitForSelector('#list.on'); await until(async () => (await pictures(page)).some(([k]) => k === 'old')); const { records: [r] } = await stored(page);
  assert.deepStrictEqual([r.format, r.title, r.artist, r.editedAt, r.by, r.on, r.openedAt], [3, '지어낸 곡', format === 1 ? '아무개' : '바꾼 이름', 10, 'other', 3, 5]);
  assert.strictEqual(await page.evaluate(() => window.__app.song.settings(0).get('od').value), format === 1 ? 8 : 7.7);
  // the next opened file sweeps up the picture without a song
  await home(page); await take(page, pack({ B: '//none' }, {}, 'b.osz')); await until(async () => (await stored(page)).records.length === 2); assert.deepStrictEqual((await stored(page)).files.filter(k => /^picture/.test(k)), ['picture/old']);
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
  assert.deepStrictEqual((await stored(page)).records.map(r => [r.settings[0].od, r.title]).sort(), [[3, '지어낸 곡'], [4, '지어낸 곡']]); assert.deepStrictEqual((await pictures(page)).map(p => p[1]), [url, url]); assert.deepStrictEqual(d.errors, []);
});
run('no room for the picture: the song and its edits still count as kept', async c => {
  const { page } = c; await page.evaluate(() => { const put = IDBObjectStore.prototype.put; IDBObjectStore.prototype.put = function (v, k) { if (typeof v === 'string') throw new DOMException('full', 'QuotaExceededError'); return put.call(this, v, k); }; });
  await take(page, pack({ A: '0,0,"a.jpg",0,0' }, { 'a.jpg': jpg })); await small(page); await sleep(300); await page.evaluate(() => { const { song, keeper } = window.__app; song.settings(0).set('od', 3); keeper.edited(); }); await sleep(700);
  assert.deepStrictEqual(await page.evaluate(() => [window.__app.keeper.ok, window.__app.store.works, [...document.querySelectorAll('[data-unkept]')].map(e => e.textContent).join('')]), [true, true, '']); const { files, records } = await stored(page); assert.deepStrictEqual([files.length, records[0].settings[0].od], [1, 3]);
});
run('a set with random bytes for a picture is opened like any other', async ({ page }) => { const s = await sampleOsz(); await openFile(page, s.path); assert.strictEqual(await small(page), null); assert.strictEqual(await page.evaluate(() => window.__log.errors.length), 0); });

await pool(jobs, 3);
await browser.close(); await closeCore(); finish();
