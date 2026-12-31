// How the screens around the editor look and answer: ratings and colours, words, long names, places for the fingers, pictures, the slide in. Usage: node e2e/look.mjs [part of a name]
import { closeCore, core, OBJECTS, sampleOsz, TIMING } from './fixtures.mjs';
import { assert, back, chromium, finish, open, openChart, openFile, openSetup, pool, sleep, test, type } from './lib.mjs';

const browser = await chromium.launch();
const { zip, fixtures: f } = await core();
const set = await sampleOsz();
const jobs = [];
const run = (name, o, fn) => jobs.push(() => test(name, async () => {
  const c = await open(browser, { host: 'saves', dpr: 2, ...o });
  await fn(c);
  assert.deepStrictEqual(c.errors, [], 'console errors'); assert.deepStrictEqual(c.requests, [], 'network requests');
  await c.context.close();
}));
const SIZES = [[320, 568], [360, 740], [384, 722], [412, 915], [1280, 800]];
const on = (page, label) => page.locator('.screen.on').getByLabel(label, { exact: true });
const maker = await browser.newPage();
const paint = async (a, b) => Buffer.from((await maker.evaluate(([a, b]) => { const c = document.createElement('canvas'); c.width = 960; c.height = 540; const x = c.getContext('2d'); x.fillStyle = a; x.fillRect(0, 0, 960, 540); x.fillStyle = b; x.fillRect(480, 0, 480, 540); return c.toDataURL('image/png'); }, [a, b])).split(',')[1], 'base64');
const pictures = { white: await paint('#fff', '#fff'), black: await paint('#000', '#000'), colours: await paint('#ffe000', '#00e0ff') };
/** charts: [name, change of sampleOsu]; `title` = the one that is shown */
const pack = (charts, { title = '지어낸 곡', picture = null, file = 'made-up.osz' } = {}) => ({ name: file, mimeType: '', buffer: Buffer.from(zip.writeZip(null, new Map(), [
  ...charts.map(([difficulty, o = {}], i) => ({ name: `${i}.osu`, data: f.utf8(f.sampleOsu({ timing: TIMING, objects: OBJECTS, difficulty, ...o }).replace('TitleUnicode:지어낸 곡', () => `TitleUnicode:${title}`)) })),
  ...(picture ? [{ name: 'bg.jpg', data: new Uint8Array(picture) }] : [])])) });
const take = async (page, file) => { await page.setInputFiles('#file', file); await page.waitForSelector('#list.on'); };
const rated = page => page.waitForFunction(() => { const l = [...document.querySelectorAll('#charts .star:not([hidden])')]; return l.length && l.every(e => e.classList.contains('known')); });
const home = async page => { await sleep(420); await page.locator('#listBack').tap(); await page.waitForSelector('#home.on'); await sleep(420); };
/** Of each row that can be rated: what it shows, and what the song says. */
const stars = async page => { await sleep(60); await rated(page); await sleep(150); return page.evaluate(() => { const { song } = window.__app; return song.difficulties.map((d, i) => { const row = document.querySelectorAll('#charts .item')[i], s = song.isMania(d.entry.index) ? song.stars(d.entry.index) : null, e = row.querySelector('.star'); return { shown: e?.textContent ?? null, want: s === null ? null : `★ ${(Math.floor(s * 100) / 100).toFixed(2)}`, tag: e && getComputedStyle(e).backgroundColor, strip: getComputedStyle(row.querySelector('.ground')).backgroundColor, small: row.querySelector('small').textContent }; }); }); };

run('every row has the rating of the song in its colour, also after an edit, another key count and a new difficulty', {}, async c => {
  const { page, T } = c; await openFile(page, set.path); const check = async why => { const l = await stars(page); for (const r of l) assert.strictEqual(r.shown, r.want, why); return l; };
  const first = await check('opened'); assert.strictEqual(first.filter(r => r.want).length, 4); for (const r of first.slice(0, 3)) assert.strictEqual(r.tag, r.strip, 'the row has the colour of its rating'); assert.match(first[0].small, /^66 notes /);
  await openChart(page, 0); await T.goTo(3000); for (let i = 0; i < 6; i++) await T.tapAt(i, 3100); await sleep(420); await page.locator('#workBack').tap(); const second = await check('edited');
  assert.match(second[0].small, /^72 notes /); assert.notStrictEqual(second[0].shown, first[0].shown); assert.notStrictEqual(second[0].strip, first[0].strip); assert.strictEqual(second[1].shown, first[1].shown);
  await sleep(420); await openSetup(page, 0); await on(page, '4K').tap(); await page.locator('#askYes').tap(); await back(page, 'setup'); const third = await check('fewer keys'); assert.notStrictEqual(third[0].shown, second[0].shown); assert.match(await page.locator('#charts b').first().innerText(), /^\[4K\] /);
  await page.locator('#toMake').tap(); await sleep(420); await page.locator('#makeGo').tap(); await page.waitForSelector('#work.on'); await sleep(420); for (const l of [0, 2, 4, 1, 3]) await T.tapAt(l, 1000 + l * 100); const n = (await T.notes()).length; assert(n >= 4); await sleep(420); await page.locator('#workBack').tap(); const all = await check('a new one'); assert.strictEqual(all.length, 6); assert(all[5].small.startsWith(`${n} notes `)); assert.notStrictEqual(all[5].shown, '★ 0.00');
});
run('no word says on the list or at home what was done to a song', {}, async c => {
  const { page, T, context } = c; await openFile(page, set.path); await openChart(page, 0); await T.tapAt(3, 1200); await sleep(420); await page.locator('#workBack').tap(); await sleep(420); await openSetup(page, 1); await on(page, 'OD +').tap(); await back(page, 'setup');
  await page.locator('#toMake').tap(); await sleep(420); await page.locator('#makeGo').tap(); await page.waitForSelector('#work.on'); await sleep(420); await page.locator('#workBack').tap(); await rated(page); const gone = /설정|새(?! 난이도$)|소수|같은 이름|교체|다른 모드|[+−]\d|제안/;
  for (const r of await page.locator('#charts .item').all()) { const t = await r.innerText(); assert(!gone.test(t), t); } assert(!gone.test(await page.locator('#list .wedge').innerText()));
  await page.waitForTimeout(700); await home(page); const row = await page.locator('#kept .item').innerText(); assert.match(row, /^지어낸 곡\s+아무개\s+\d+\/\d+ \d\d:\d\d$/);
  const d = await open(browser, { context }); await d.page.waitForSelector('#kept .item'); assert.strictEqual(await d.page.locator('#kept .item').innerText(), row); assert.strictEqual(await d.page.title(), 'maniaedit');
});
run('a row that cannot be edited is grey with a lock, and opens to be looked at', {}, async c => {
  const { page, T } = c; await openFile(page, set.path); await rated(page); const locked = page.locator('#charts .item').nth(3);
  assert.deepStrictEqual(await page.locator('#charts .item').evaluateAll(l => l.map(e => e.querySelectorAll('.lock').length)), [0, 0, 0, 1, 1]); assert.strictEqual(await locked.locator('.lock').innerText(), ''); assert(await locked.locator('.lock').getAttribute('aria-label'));
  const [r, g, b] = await locked.locator('.ground').evaluate(e => getComputedStyle(e).backgroundColor.match(/\d+/g).map(Number)); assert(Math.max(r, g, b) - Math.min(r, g, b) < 30, 'grey'); assert(await locked.locator('.star').isVisible());
  await locked.locator('.open').tap(); await page.waitForSelector('#work.on'); await sleep(420); const before = await T.notes(); await T.tapAt(3, 1200); assert.deepStrictEqual(await T.notes(), before); await page.locator('#workBack').tap(); await sleep(420);
  assert(await page.locator('#charts .item').nth(4).locator('.open').isDisabled(), 'another mode has nothing to show');
});
const LONG = ['끝이 없이 길어지는 난이도 이름 '.repeat(7).trim(), '終わりのない譜面'.repeat(13), 'W'.repeat(120)];
for (const [width, height] of SIZES) run(`names of over a hundred letters keep to their places, ${width}x${height}`, { width, height }, async c => {
  const { page } = c; for (const [n, title] of LONG.entries()) {
    await take(page, pack(LONG.map(l => [l]), { title, file: `${n}.osz` })); await rated(page); await sleep(1000);
    const bad = await page.evaluate(() => { const [l, r] = (b => [b.left, b.right])(document.querySelector('#list').getBoundingClientRect()), out = []; for (const e of document.querySelectorAll('#list h1, #list p, #list .words, #list .gear, #list .star')) { const b = e.getBoundingClientRect(); if (e.textContent !== '' && (b.left < l || b.right > r)) out.push(e.className || e.id); }
      for (const row of document.querySelectorAll('#charts .item')) { const o = row.querySelector('.open').getBoundingClientRect(), g = row.querySelector('.gear').getBoundingClientRect(), b = row.querySelector('b').getBoundingClientRect(); if (g.left - o.right < 8 || b.right > o.right || b.height > 62) out.push([o.right, g.left, b.right, b.height]); }
      if (document.querySelector('#list .wedge').offsetHeight > 105) out.push('heading'); return out; }); assert.deepStrictEqual(bad, []);
    await openSetup(page, n); assert.strictEqual(await on(page, 'Difficulty Name').inputValue(), LONG[n].slice(0, 255)); await back(page, 'setup'); await page.locator('#listExport').tap(); await sleep(420); await page.locator('#sheetClose').tap(); await home(page);
  }
  assert.deepStrictEqual(await page.locator('#kept .item').evaluateAll(l => l.filter(e => e.querySelector('b').getBoundingClientRect().right > e.querySelector('.next').getBoundingClientRect().left + 1 || e.offsetHeight > 90).length), 0);
});
/** Each button and slider can be pressed in its middle and near its edges, and is large enough. */
const reach = (page, where) => page.evaluate(where => {
  const bad = [], root = document.querySelector(where), look = root.closest('.look, #app').getBoundingClientRect(); let n = 0;
  for (const e of root.querySelectorAll('button, label#pick, .track, input:not([type=file]), select, textarea')) {
    if (!e.getClientRects().length || e.closest('#sound') && where !== '#sound') continue;
    e.closest('.scroll')?.scrollTo(0, 0); e.scrollIntoView({ block: 'nearest', inline: 'nearest' }); const b = e.getBoundingClientRect(), name = e.id || e.getAttribute('aria-label') || e.textContent || e.className; n++;
    const least = e.matches('.main, .bk, .fb, .gear, .open, #pick, #demo, .track, #ask button, .number button') ? 48 : 44; if (e.matches('.keys button') ? b.width < 43.9 || b.height < 48 : b.width < least - .1 || b.height < least - .1) bad.push(`${name}: ${b.width.toFixed(1)}x${b.height.toFixed(1)}`);
    const l = Math.max(b.left, look.left), r = Math.min(b.right, look.right); if (b.bottom > innerHeight + .5 || r - l < 43.9) bad.push(`${name} out of view`);
    if (!e.disabled) for (const [x, y] of [[.5, .5], [.12, .5], [.88, .5], [.5, .12], [.5, .88]]) { const hit = document.elementFromPoint(l + (r - l) * x, b.top + b.height * y); if (hit !== e && !e.contains(hit) && hit?.closest('label, .box') !== e.closest('.box') && !(e.matches('textarea, input') && hit?.closest('.undo'))) bad.push(`${name} at ${x}, ${y}: ${hit?.id || hit?.className}`); }
  }
  return [n > 0, bad];
}, where);
for (const [width, height] of SIZES) run(`every button of every screen can be pressed all over, ${width}x${height}`, { width, height }, async c => {
  const { page } = c, ok = async (s, ms = 1000) => { await sleep(ms); assert.deepStrictEqual(await reach(page, s), [true, []], s); };
  await ok('#home'); await openFile(page, set.path); await ok('#list'); await page.locator('#list .fb[data-sound]').tap(); await ok('#sound', 450); await page.locator('#list .fb[data-sound]').tap(); await sleep(420);
  await openSetup(page, 0); await ok('#setup'); await on(page, 'HP +').tap(); await type(page, 'Difficulty Name', 'Other'); await page.keyboard.press('Enter'); await ok('#setup', 420); await on(page, '4K').tap(); await ok('#ask'); await page.locator('#askNo').tap(); await sleep(420); await back(page, 'setup');
  await page.locator('#toInfo').tap(); await ok('#info'); await back(page, 'info'); await page.locator('#toMake').tap(); await ok('#make'); await page.locator('[data-kind=copy]').tap(); await ok('#make', 100); await back(page, 'make');
  await page.locator('#listExport').tap(); await ok('#sheet'); await page.locator('#sheetClose').tap(); await sleep(420); await page.locator('#charts [data-report]').tap(); await ok('#report'); await page.locator('#reportClose').tap(); await home(page); await ok('#home');
});
run('the picture of the song is behind the list and in its row at home; without one there are drawn lanes', {}, async c => {
  const { page } = c, behind = () => page.evaluate(() => { const c = document.querySelector('#picture'), d = c.width ? [...c.getContext('2d').getImageData(3, c.height >> 1, 1, 1).data].slice(0, 3).join() : ''; return [c.dataset.picture ?? '', d, getComputedStyle(c).opacity]; });
  await take(page, pack([['A']], { picture: pictures.colours, title: 'one' })); await page.waitForFunction(() => document.querySelector('#picture').dataset.picture === 'here'); await sleep(400); assert.deepStrictEqual(await behind(), ['here', '255,224,0', '1']); await openSetup(page, 0); await sleep(300); assert(await page.locator('#picture').isVisible(), 'behind the settings too'); await back(page, 'setup');
  await sleep(300); await home(page); await take(page, pack([['A']], { title: 'two', file: '2.osz' })); await page.waitForFunction(() => document.querySelector('#picture').dataset.picture === 'none'); await sleep(400); assert.deepStrictEqual((await behind())[2], '0'); assert.match(await page.evaluate(() => getComputedStyle(document.querySelector('#backdrop')).backgroundImage), /^url\("data:image\/svg/); await sleep(300); await home(page);
  const rows = () => page.evaluate(() => [...document.querySelectorAll('#kept .item')].map(e => [e.querySelector('b').textContent, getComputedStyle(e.querySelector('.art')).backgroundImage.slice(5, 19)])); assert.deepStrictEqual(await rows(), [['two', 'data:image/svg'], ['one', 'data:image/jpe']]); await page.reload(); await page.waitForSelector('#kept .art[style*=url]'); assert.deepStrictEqual(await rows(), [['two', 'data:image/svg'], ['one', 'data:image/jpe']]);
  await page.locator('#demo').tap(); await page.waitForSelector('#work.on'); assert(!await page.locator('#backdrop').isVisible(), 'nothing behind the chart'); await sleep(420); await page.locator('#workBack').tap(); await page.waitForFunction(() => document.querySelector('#picture').dataset.picture === 'none');
});
/** The lowest contrast of each text with what is really behind it: the same screen is taken without its words. */
const faint = async (page, where) => {
  const list = await page.evaluate(where => { const out = [], range = document.createRange(); for (const e of document.querySelectorAll(`${where} *`)) { if (!e.checkVisibility({ opacityProperty: true, visibilityProperty: true }) || e.closest('.star, #sound, button:disabled, .fb:disabled') || e.matches('option')) continue; const field = e.matches('input:not([type=file]), textarea, select'); const node = field ? e : [...e.childNodes].find(n => n.nodeType === 3 && n.textContent.trim()); if (!node) continue; range.selectNode(node); const b = (field ? e : range).getBoundingClientRect(); if (!b.width || b.top < 0 || b.bottom > innerHeight) continue; if (e.closest('.scroll')) { const s = e.closest('.scroll').getBoundingClientRect(); if (b.top < s.top || b.bottom > s.bottom) continue; } const o = field ? 12 : 0; out.push([(field ? e.value : node.textContent).slice(0, 20), getComputedStyle(e).color, b.left + o, b.top + o, b.width - 2 * o, b.height - 2 * o]); } return out; }, where);
  const style = await page.addStyleTag({ content: '*, *::placeholder { color: transparent !important; caret-color: transparent !important; animation-play-state: paused !important; } svg { visibility: hidden !important; }' }); await sleep(120); const png = (await page.screenshot({ scale: 'css' })).toString('base64'); await style.evaluate(e => e.remove());
  return maker.evaluate(async ([png, list]) => { const i = new Image(); i.src = `data:image/png;base64,${png}`; await i.decode(); const c = document.createElement('canvas'); c.width = i.width; c.height = i.height; const x = c.getContext('2d', { willReadFrequently: true }); x.drawImage(i, 0, 0);
    const lum = c => { const [r, g, b] = c.map(v => (v /= 255) <= .04045 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4); return .2126 * r + .7152 * g + .0722 * b; }, out = [];
    for (const [text, color, l, t, w, h] of list) { const own = lum(color.match(/[\d.]+/g).slice(0, 3).map(Number)), x0 = Math.max(0, Math.round(l)), d = x.getImageData(x0, Math.round(t), Math.max(1, Math.round(Math.min(w, c.width - x0))), Math.max(1, Math.round(h))).data, all = []; for (let k = 0; k < d.length; k += 4) { const u = lum([d[k], d[k + 1], d[k + 2]]); all.push((Math.max(u, own) + .05) / (Math.min(u, own) + .05)); } all.sort((a, b) => a - b); const low = all[Math.floor(all.length * .02)]; if (low < 4.5) out.push(`${text}: ${low.toFixed(1)}`); }
    return [list.length > 0, out]; }, [png, list]);
};
for (const [name, picture] of Object.entries(pictures)) run(`words are readable on a ${name} picture`, {}, async c => {
  const { page } = c, ok = async s => { await sleep(1000); assert.deepStrictEqual(await faint(page, s), [true, []], s); };
  await take(page, pack([['A'], ['B', { keys: 4 }], ['C', { version: 128, objects: ['36,192,1000.5,1,0,0:0:0:0:'] }]], { picture, title: '한 곡' })); await page.waitForFunction(() => document.querySelector('#picture').dataset.picture === 'here'); await rated(page); await ok('#list'); await openSetup(page, 0); await on(page, 'OD +').tap(); await ok('#setup'); await back(page, 'setup');
  await page.locator('#toInfo').tap(); await ok('#info'); await back(page, 'info'); await page.locator('#toMake').tap(); await ok('#make'); await back(page, 'make'); await page.locator('#listExport').tap(); await ok('#sheet'); await page.locator('#sheetClose').tap(); await page.evaluate(() => { for (const e of document.querySelectorAll('[data-unkept]')) e.textContent = '이 화면을 닫으면 사라짐'; }); await ok('#list'); await home(page); await page.waitForSelector('#kept .art[style*=url]'); await page.evaluate(() => { document.querySelector('#homeNote').textContent = '여는 중'; }); await ok('#home');
});
run('a tap while a screen still slides in counts, at the place where things come to rest', {}, async c => {
  const { page, T } = c; await openFile(page, set.path); await sleep(1000); const at = async s => { const b = await page.locator(s).first().boundingBox(); return [b.x + b.width / 2, b.y + b.height / 2]; };
  const gear = await at('#charts .item:nth-child(2) .gear'), row = await at('#charts .item:nth-child(3) .open'), listBack = await at('#listBack'); await openSetup(page, 0); await sleep(700); const od = await at('#setup [aria-label="OD +"]'), leave = await at('#setupBack'); await T.tap(...leave); await page.waitForSelector('#list.on');
  assert(await page.locator('#list.enter').count(), 'it is still sliding'); await T.tap(...gear); await page.waitForSelector('#setup.on', { timeout: 1000 }); assert(await page.locator('#setup.enter').count()); await T.tap(...od); await sleep(40); assert.strictEqual(await page.locator('#setup .number:last-child strong').innerText(), '8.1');
  await T.tap(...leave); await page.waitForSelector('#list.on'); await T.tap(...row); await page.waitForSelector('#work.on', { timeout: 1000 }); await sleep(420); await page.locator('#workBack').tap(); await page.waitForSelector('#list.on'); await T.tap(...listBack); await sleep(60); // from the arrow of the work screen, at the top, to the one at the bottom
  assert(await page.locator('#home.on').count());
});
/** How far the words of the buttons at the bottom stay from the leaning sides, and what of a high row lies on its coloured strip. */
const clear = page => page.evaluate(() => { const out = {}, range = document.createRange(), box = n => { range.selectNodeContents(n); return range.getBoundingClientRect(); };
  for (const b of document.querySelectorAll('.screen.on .fb, #sheet.on .fb')) { if (!b.getClientRects().length) continue; const w = b.querySelector('.word-of'), t = box(w), f = b.querySelector('.face').getBoundingClientRect(), m = (f.top + f.bottom) / 2; out[w.textContent] = [t.left - f.left - (m - t.top) * .2, f.right - t.right - (t.bottom - m) * .2].map(v => +v.toFixed(1)); } return out; });
for (const [width, height] of [...SIZES, [375, 667]]) run(`words keep off the leaning sides, ${width}x${height}`, { width, height }, async c => {
  const { page } = c, ok = async () => { await sleep(1000); const l = await clear(page); assert(Object.keys(l).length); for (const [w, s] of Object.entries(l)) assert(Math.min(...s) >= 4, `${w}: ${s}`); };
  await ok(); await openFile(page, set.path); await ok(); await openSetup(page, 0); await ok(); await back(page, 'setup');
  await page.locator('#toInfo').tap(); await sleep(420); for (const f of ['Title', 'Creator', 'Tags']) await type(page, f, 'a long text of many words that fills more than one line '.repeat(3)); await page.keyboard.press('Enter'); await back(page, 'info'); await page.locator('#listExport').tap(); await ok();
  const row = await page.evaluate(() => { const r = document.querySelector('#sheetList .item'), g = r.querySelector('.ground'), m = new DOMMatrix(getComputedStyle(g).transform), h = r.offsetHeight, l = r.getBoundingClientRect().left + parseFloat(getComputedStyle(g).left); const range = document.createRange(); range.selectNodeContents(r.querySelector('.diff b')); const t = range.getBoundingClientRect(); return { h, lean: -m.c * h, bottom: l + m.c * h / 2, room: t.left - (l + 13 - m.c * (h / 2 - (t.top - r.getBoundingClientRect().top))) }; });
  assert(row.h > 150, 'a high row'); assert(row.lean < 24.5 && row.room >= 4 && row.bottom >= 0, JSON.stringify(row));
});
run('work in a folder that lazer passes over is named on the export screen, and nowhere else', {}, async c => {
  const { page, T } = c, osu = d => f.utf8(f.sampleOsu({ timing: TIMING, objects: OBJECTS, difficulty: d })); await take(page, { name: 'a.osz', mimeType: '', buffer: Buffer.from(zip.writeZip(null, new Map(), [{ name: 'a.osu', data: osu('A') }, { name: 'sub/b.osu', data: osu('B') }])) });
  const facts = async () => { await page.locator('#listExport').tap(); await sleep(420); const t = await page.locator('#sheetFacts').innerText(); await page.locator('#sheetClose').tap(); await sleep(420); return t; }; assert(!/lazer/.test(await facts()));
  await openChart(page, 1); await T.tapAt(3, 1200); await sleep(420); await page.locator('#workBack').tap(); await sleep(420); assert(!/lazer/.test(await page.locator('#list').innerText())); assert.match(await facts(), /^lazer가 무시함: sub\/b\.osu$/m);
});
run('the practice song names nobody; a difficulty of another mode is a source without a remark', {}, async c => {
  const { page } = c; await page.locator('#demo').tap(); await page.waitForSelector('#work.on'); await sleep(420); await page.locator('#workBack').tap(); await sleep(420); assert.strictEqual(await page.locator('#listBy').innerText(), ''); await home(page);
  await openFile(page, set.path); await page.locator('#toMake').tap(); await sleep(420); assert.strictEqual(await page.locator('#makeFields option').last().innerText(), 'Other mode');
  await type(page, 'Difficulty Name', 'hard'); await page.keyboard.press('Enter'); await sleep(400); assert(await page.locator('#makeGo').isDisabled()); assert.strictEqual(await page.locator('#makeGo .face').evaluate(e => getComputedStyle(e).opacity), '1', 'nothing shows through');
});
run('four songs lie on the first screen of a low phone without scrolling', { width: 320, height: 568 }, async c => {
  const { page } = c; for (const n of [1, 2, 3, 4]) { await take(page, pack([['A']], { title: `song ${n}`, file: `${n}.osz` })); await home(page); } await sleep(500); assert.strictEqual(await page.locator('#kept .item').count(), 4); assert.deepStrictEqual(await page.locator('#home .scroll').evaluate(e => [e.scrollHeight - e.clientHeight, e.scrollTop]), [0, 0]);
});
run('a screen at rest is not laid out or styled anew all the time', {}, async c => {
  const { page, cdp } = c; await cdp.send('Performance.enable'); const styled = async () => (await cdp.send('Performance.getMetrics')).metrics.find(m => m.name === 'RecalcStyleCount').value, quiet = async why => { await sleep(1500); const a = await styled(); await sleep(1000); const n = await styled() - a; assert(n < 10, `${why}: ${n}`); };
  assert.deepStrictEqual(await page.locator('.menu .triangles svg').evaluateAll(l => l.map(e => [e.clientWidth, e.clientHeight])), [[420, 400], [420, 400]], 'triangles as large as they are drawn');
  await quiet('home'); await openFile(page, set.path); await openChart(page, 0); await sleep(420); await page.locator('#workBack').tap(); await rated(page); assert(await page.evaluate(() => document.getAnimations().some(a => a.animationName === 'rise' && a.playState === 'running' && a.effect.target.closest('#list')))); await quiet('list');
  await page.locator('#listExport').tap(); await quiet('export'); assert(await page.evaluate(() => document.getAnimations().filter(a => a.effect.target.closest('#list') && a.playState === 'running').length === 0), 'what is covered stands still');
});
run('rows stay the same elements, and where the list was', {}, async c => {
  const { page } = c; await take(page, pack(Array.from({ length: 40 }, (_, i) => [`Level ${i + 1}`, { objects: OBJECTS.slice(0, 6 + i) }]))); await rated(page); assert.strictEqual(await page.locator('#charts .item').count(), 40); await page.evaluate(() => { window.__rows = [...document.querySelectorAll('#charts .item')]; });
  await page.locator('#charts .item').nth(30).scrollIntoViewIfNeeded(); const top = () => page.locator('#charts').evaluate(e => e.scrollTop), was = await top(); await openSetup(page, 30); await on(page, 'OD +').tap(); await back(page, 'setup'); assert(Math.abs(await top() - was) < 12); assert(await page.evaluate(() => window.__rows.every((e, i) => document.querySelectorAll('#charts .item')[i] === e)));
  const t = await page.evaluate(() => { const l = [...document.querySelectorAll('#charts .item')].map(e => e.offsetTop); return l.every((v, i) => !i || v > l[i - 1]); }); assert(t);
});
run('nothing moves for those who asked for that', {}, async c => {
  const { page } = c; await page.emulateMedia({ reducedMotion: 'reduce' }); await openFile(page, set.path); assert.strictEqual(await page.evaluate(() => document.getAnimations().length), 0); await openSetup(page, 0); assert.strictEqual(await page.evaluate(() => document.getAnimations().length), 0); await page.locator('#setup [data-sound]').tap(); assert.strictEqual(await page.evaluate(() => document.getAnimations().length), 0);
});

await pool(jobs, 4);
await browser.close(); await closeCore(); finish();
