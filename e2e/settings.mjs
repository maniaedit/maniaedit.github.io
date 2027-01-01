// The settings behind the list of difficulties, by touch and keyboard, at two sizes. Usage: node e2e/settings.mjs [part of a name]
import { closeCore, core, longOsz, OBJECTS, sampleOsz } from './fixtures.mjs';
import { assert, back, chromium, finish, keyboard, open, openChart, openFile, openSetup, pool, sleep, test, type } from './lib.mjs';

const browser = await chromium.launch();
const { osu, zip } = await core();
const set = await sampleOsz(), long = await longOsz();
const jobs = [], alone = [];
/** `where`: the tests that must not wait for others between two taps run one after the other */
const run = (name, fn, where = jobs) => { for (const [width, height, dpr] of [[384, 722, 3.75], [320, 568, 2]]) where.push(() => test(`${name}, ${width} px`, async () => {
  const c = await open(browser, { width, height, dpr, host: 'saves' }); c.kb = height > 600 ? 300 : 250;
  await fn(c);
  assert.deepStrictEqual(c.errors, [], 'console errors'); assert.deepStrictEqual(c.requests, [], 'network requests');
  await c.context.close();
})); };
const on = (page, label) => page.locator('.screen.on').getByLabel(label, { exact: true });
const mid = async (page, label) => { const b = await on(page, label).boundingBox(); return [b.x + b.width / 2, b.y + b.height / 2, b]; };
const number = (page, which) => page.locator('#setupFields .number').nth(which === 'HP' ? 0 : 1);
const value = async (page, which) => Number(await number(page, which).locator('strong').innerText());
const row = (page, n) => page.locator('#charts .item').nth(n);
const text = async loc => (await loc.innerText()).replace(/\s+/g, ' ').trim();
/** All that a row says: what the song says itself. No word about what was done to it. */
const rowText = (page, n) => page.evaluate(async n => { const { song } = window.__app, { index } = song.difficulties[n].entry, notes = song.notesOf(index), row = document.querySelectorAll('#charts .item')[n]; return `[${song.keys(index).value}K] ${song.nameOf(index)} ${notes.length.toLocaleString('en-US')} notes · ${row.querySelector('small').textContent.split('·').slice(1).map(t => t.trim()).join(' · ')} ${(Math.floor(song.stars(index) * 100) / 100).toFixed(2)}`.replace(/\s+/g, ' '); }, n);
const lines = b => new TextDecoder().decode(b).split('\r\n');
const exported = async page => {
  await page.locator('#listExport').tap(); await sleep(420); await page.waitForFunction(() => !document.querySelector('#sheetSave').disabled); const list = await text(page.locator('#sheetList')), facts = await text(page.locator('#sheetFacts'));
  await page.locator('#sheetSave').tap(); await page.waitForFunction(() => document.querySelector('#sheetState').textContent === '내보냄');
  const bytes = Uint8Array.from(await page.evaluate(() => Array.from(window.__saved.at(-1).bytes))); await page.locator('#sheetClose').tap(); await sleep(420); return { list, facts, bytes, set: zip.openOsz(bytes) };
};
/** [file name, lines that went, lines that came] of every .osu that is not as it was */
const changedLines = (was, now) => { const a = zip.openOsz(was); return a.zip.entries.flatMap((e, i) => { const o = now.zip.entries[i], x = zip.readEntry(e), y = zip.readEntry(o); if (Buffer.from(x).equals(Buffer.from(y))) return []; const p = lines(x), q = lines(y); return [[i, p.filter(l => !q.includes(l)), q.filter(l => !p.includes(l))]]; }); };

run('OD by taps, by holding, by dragging; one tap puts it back; only its line is exported', async c => {
  const { page, T } = c; await openFile(page, set.path); await openSetup(page, 0); assert.strictEqual(await value(page, 'OD'), 8);
  for (let i = 0; i < 5; i++) await T.tapEl('#setupFields .number:last-child button[aria-label="OD +"]'); assert.strictEqual(await value(page, 'OD'), 8.5);
  const undo = number(page, 'OD').locator('.undo'); assert.strictEqual(await text(undo), 'OD 8.5', 'all of the value is the button'); await undo.tap(); assert.strictEqual(await value(page, 'OD'), 8); await sleep(420); await undo.tap(); assert.strictEqual(await value(page, 'OD'), 8.5, 'the same button takes it back');
  await sleep(420); { const b = await undo.boundingBox(), x = b.x + b.width / 2, y = b.y + b.height / 2; await T.tap(x, y); await sleep(100); await T.tap(x, y); } assert.strictEqual(await value(page, 'OD'), 8, 'a double tap is one');
  const [x, y] = await mid(page, 'OD +'); await T.tap(x, y); await T.tap(x, y, 480); assert.strictEqual(await value(page, 'OD'), 8.5, 'held once: the next half'); await T.tap(x, y, 730); assert.strictEqual(await value(page, 'OD'), 9.5);
  await T.tap(x, y, 2500); assert.strictEqual(await value(page, 'OD'), 10); const [mx, my] = await mid(page, 'OD −'); await T.tap(mx, my); assert.strictEqual(await value(page, 'OD'), 9.9);
  const t = await number(page, 'HP').locator('.track').boundingBox(), ty = t.y + 25; await T.tap(t.x + 10, ty); assert.strictEqual(await value(page, 'HP'), 8, 'a touch alone moves nothing');
  await T.drag(t.x + t.width * .3, ty, t.x + t.width * .3 - 8 - t.width * .25, ty + 6); assert.strictEqual(await value(page, 'HP'), 5.5); await T.drag(t.x + t.width * .5, ty, t.x - 60, ty); assert.strictEqual(await value(page, 'HP'), 0); await T.drag(t.x, ty, t.x + t.width * .5 + 8, ty); assert.strictEqual(await value(page, 'HP'), 5);
  await back(page, 'setup'); assert.strictEqual(await text(row(page, 0)), await rowText(page, 0), 'no word about the change'); const out = await exported(page); assert.strictEqual(out.list, 'Hard HP 8.0 → 5.0 OD 8.0 → 9.9');
  assert.deepStrictEqual(changedLines(set.bytes, out.set), [[0, ['HPDrainRate:8', 'OverallDifficulty:8'], ['HPDrainRate:5', 'OverallDifficulty:9.9']]]);
  await openSetup(page, 0); await number(page, 'HP').locator('.undo').tap(); await number(page, 'OD').locator('.undo').tap(); await back(page, 'setup'); const same = await exported(page); assert.strictEqual(same.list, '바뀐 것 없음'); assert(Buffer.from(same.bytes).equals(Buffer.from(set.bytes)));
});
run('a thumb just beside − still means it, the value further on is the way back; at 10.0 both stay on their line', async c => {
  const { page, T } = c; await openFile(page, set.path); await openSetup(page, 0); const od = number(page, 'OD'), m = await on(page, 'OD −').boundingBox(), y = m.y + m.height / 2, beside = async (px, dy = 0) => { await T.tap(m.x - px, y + dy); await sleep(60); return value(page, 'OD'); };
  assert.strictEqual(await beside(0 - 20), 7.9); assert.strictEqual(await beside(3), 7.8); assert.strictEqual(await beside(8), 7.7); assert.strictEqual(await beside(6, 27), 7.6); assert.strictEqual(await beside(20), 8, 'the way back'); await sleep(420); assert.strictEqual(await beside(20), 7.6);
  const places = () => od.evaluate(e => { const q = s => { const r = e.querySelector(s).getBoundingClientRect(); return [r.top + r.height / 2, r.left, r.right]; }, [n, , end] = q('strong'), [a, left] = q('.icon-of'), i = e.querySelector('.undo svg').getBoundingClientRect(), minus = e.querySelector('.step').getBoundingClientRect(); return { n, level: Math.abs(n - a), apart: left - end, free: minus.left - 9 - i.right }; }), before = await places();
  const [x, top] = await mid(page, 'OD +'); await T.tap(x, top, 3200); assert.strictEqual(await value(page, 'OD'), 10); const now = await places(); for (const p of [before, now]) assert(p.level < 2 && p.apart >= -1 && p.free >= 0, JSON.stringify(p)); assert(Math.abs(now.n - before.n) < 1, 'the number does not jump');
});
run('a form begins at its top, also after another song was left further down', async c => {
  const { page } = c, top = s => page.locator(`#${s} .scroll`).evaluate(e => e.scrollTop), down = s => page.locator(`#${s} .scroll`).evaluate(e => { e.scrollTop = 999; return e.scrollTop; }); await page.setViewportSize({ width: 320, height: 420 }); await openFile(page, set.path);
  const enter = { info: () => page.locator('#toInfo').tap(), setup: () => openSetup(page, 0), make: () => page.locator('#toMake').tap() };
  for (const [s, go] of Object.entries(enter)) { await go(); await page.waitForSelector(`#${s}.on`); await sleep(420); assert(await down(s) > 20, s); await back(page, s); }
  await page.locator('#listBack').tap(); await page.waitForSelector('#home.on'); await openFile(page, long.path); await sleep(420);
  for (const [s, go] of Object.entries(enter)) { await go(); await page.waitForSelector(`#${s}.on`); await sleep(100); assert.strictEqual(await top(s), 0, s); assert(await page.locator(`#${s} h1`).isVisible(), 'with its cover'); await sleep(420); await back(page, s); }
});
run('a finger that scrolls past changes no value; the settings scroll above a keyboard', async c => {
  const { page, T } = c; await openFile(page, set.path); await openSetup(page, 0); const { height } = page.viewportSize(); await keyboard(page, height - 330);
  const scrolled = () => page.locator('#setup .scroll').evaluate(e => e.scrollTop); let far = 0;
  for (const label of ['HP −', 'HP +', '4K', '9K', 'track']) for (const dy of [-120, 120]) {
    const e = label === 'track' ? number(page, 'HP').locator('.track') : on(page, label); await e.evaluate(e => e.scrollIntoView({ block: 'center' })); await sleep(60); const r = await e.boundingBox(), x = r.x + r.width * (label === 'track' ? .6 : .5), y = r.y + r.height / 2, was = await scrolled(); assert(y > 60 && y < 250, `${label} at ${y}`);
    await T.down(1, x, y); await T.glide(1, x, y, x + 12, y + dy, 12); await T.up(1); await sleep(150); far = Math.max(far, Math.abs(await scrolled() - was));
    assert.deepStrictEqual([await value(page, 'HP'), await value(page, 'OD'), await page.locator('#ask.on').count(), await page.evaluate(() => window.__app.song.changed)], [8, 8, 0, false], `${label} ${dy}`);
  }
  assert(far > 40, `scrolled ${far}`);
  // a slow finger that first goes sideways and then down leaves by the slider, one that is taken by the browser changes nothing
  await keyboard(page, 0); const b = await number(page, 'OD').locator('.track').boundingBox(); await T.down(1, b.x + 40, b.y + 25); await T.glide(1, b.x + 40, b.y + 25, b.x + 100, b.y + 25); await T.send('touchCancel', []); T.pts.clear(); await sleep(60); assert.strictEqual(await value(page, 'OD'), 8);
  // two thumbs at once
  const [x1, y1] = await mid(page, 'HP −'), [x2, y2] = await mid(page, 'OD +'); await T.down(1, x1, y1); await T.down(2, x2, y2); await sleep(480); await T.up(1); await T.up(2); assert.deepStrictEqual([await value(page, 'HP'), await value(page, 'OD')], [7.5, 8.5]);
});
run('rename: at once, with taken and empty names refused, back with one tap; its file goes along', async c => {
  const { page } = c; await openFile(page, set.path); await openSetup(page, 0); const nameNow = () => page.evaluate(() => window.__app.song.nameOf(0)), box = page.locator('#setupFields .field').first();
  assert(await on(page, 'Difficulty Name').evaluate(e => parseFloat(getComputedStyle(e).fontSize)) >= 16);
  await type(page, 'Difficulty Name', 'Easy'); assert.strictEqual(await nameNow(), 'Hard', 'not "Eas"'); assert.strictEqual(await box.locator('.head i').innerText(), '이미 있는 이름');
  await page.keyboard.type('er'); assert.strictEqual(await nameNow(), 'Easyer'); assert.strictEqual(await box.locator('.head i').innerText(), '');
  await type(page, 'Difficulty Name', ''); assert.strictEqual(await nameNow(), 'Hard', 'an empty field keeps the name from before'); assert.strictEqual(await box.locator('.head i').innerText(), '이름 없음');
  await page.keyboard.insertText('붙여\n넣은 이름 '); assert.strictEqual(await nameNow(), '붙여 넣은 이름'); await page.keyboard.press('Enter'); assert.strictEqual(await page.evaluate(() => document.activeElement.tagName), 'BODY'); assert.strictEqual(await on(page, 'Difficulty Name').inputValue(), '붙여 넣은 이름');
  await box.locator('.undo').tap(); assert.strictEqual(await nameNow(), 'Hard'); assert.strictEqual(await on(page, 'Difficulty Name').inputValue(), 'Hard'); await sleep(420); await box.locator('.undo').tap(); assert.strictEqual(await nameNow(), '붙여 넣은 이름');
  await type(page, 'Difficulty Name', '新しい譜面'); await page.locator('#setupOpen').tap(); await page.waitForSelector('#work.on'); assert.strictEqual(await page.locator('#where b').innerText(), '新しい譜面'); await sleep(420); await page.locator('#workBack').tap(); await sleep(420); assert.match(await text(row(page, 0)), /^\[7K\] 新しい譜面 66 notes/);
  const out = await exported(page); assert.strictEqual(out.list, '新しい譜面 Difficulty Name Hard → 新しい譜面'); assert.deepStrictEqual(changedLines(set.bytes, out.set), [[0, ['Version:Hard'], ['Version:新しい譜面']]]);
});
run('text can be selected and pasted in fields, and nowhere else; long presses there are left to the phone', async c => {
  const { page } = c; await openFile(page, set.path); await openSetup(page, 0);
  const stopped = sel => page.evaluate(sel => ['contextmenu', 'selectstart'].map(t => { const e = new Event(t, { bubbles: true, cancelable: true }); document.querySelector(sel).dispatchEvent(e); return e.defaultPrevented; }), sel);
  assert.deepStrictEqual(await stopped('#setupFields input'), [false, false]); assert.deepStrictEqual(await stopped('#setupFields strong'), [true, true]);
  assert.strictEqual(await on(page, 'Difficulty Name').evaluate(e => getComputedStyle(e).userSelect), 'text');
  const input = on(page, 'Difficulty Name'); await input.tap(); await page.keyboard.press('ControlOrMeta+a'); await page.keyboard.press('ControlOrMeta+c'); await page.keyboard.press('End'); await page.keyboard.press('ControlOrMeta+v'); assert.strictEqual(await input.inputValue(), 'HardHard'); assert.strictEqual(await page.evaluate(() => window.__app.song.nameOf(0)), 'HardHard');
});
run('song info goes into every difficulty that can be written, only its own lines, and the rest is named', async c => {
  const { page, cdp } = c; await openFile(page, long.path); await openChart(page, 0); await c.T.goTo(7200); await sleep(420); await page.locator('#workBack').tap(); await sleep(420); await page.locator('#toInfo').tap(); await sleep(420);
  assert.match(await text(page.locator('#infoFields')), /^곡 정보를 못 바꾸는 파일 1 Preview 난이도마다 다름/); assert.strictEqual(await on(page, 'Preview').inputValue(), '0:01.234');
  await page.locator('.place').tap(); assert.strictEqual(await on(page, 'Preview').inputValue(), '0:07.200');
  for (const [t, ms, shown] of [['1:23.456', 83456, '1:23.456'], ['1.23', 83000, '1:23.000'], ['00:05:250', 5250, '0:05.250'], ['9000', 9000, '0:09.000'], ['', -1, '']]) { await type(page, 'Preview', t); await page.keyboard.press('Enter'); assert.strictEqual(await page.evaluate(() => window.__app.song.info.get('preview').value), ms, t); assert.strictEqual(await on(page, 'Preview').inputValue(), shown); }
  await type(page, 'Preview', '1:75'); assert.match(await text(page.locator('#infoFields .field').first()), /시각 아님/); assert.strictEqual(await page.evaluate(() => window.__app.song.info.get('preview').value), -1); await type(page, 'Preview', '0:12.5');
  await type(page, 'Title', '새 제목'); await type(page, 'Romanised Title', 'New 제 title'); assert.strictEqual(await on(page, 'Romanised Title').inputValue(), 'New  title');
  const art = await type(page, 'Romanised Artist', 'No'); await cdp.send('Input.imeSetComposition', { text: 'ㅎ', selectionStart: 1, selectionEnd: 1 }); await cdp.send('Input.insertText', { text: '한' }); await page.keyboard.type('body2'); assert.strictEqual(await art.inputValue(), 'Nobody2'); assert.strictEqual(await page.evaluate(() => window.__app.song.info.get('artist').value), 'Nobody2');
  await type(page, 'Creator', 'me'); await type(page, 'Source', 'x'); const tags = on(page, 'Tags'); await tags.tap(); await page.keyboard.press('End'); await page.keyboard.type(' stamina'); await page.keyboard.press('Enter'); await back(page, 'info');
  const out = await exported(page), diff = changedLines(long.bytes, out.set); assert.match(out.list, /^곡 정보/); assert.match(out.list, /Tags \+ stamina/); assert.match(out.list, /Preview 난이도마다 다름 → 0:12\.500/); assert.match(out.facts, /못 바꾸는 파일 1$/);
  assert.deepStrictEqual(diff.map(d => d[0]), [0, 1, 2, 3, 4, 5, 6]); for (const [, was, now] of diff) { assert.strictEqual(was.length, 7); assert.deepStrictEqual(now.map(l => l.split(':')[0]), ['PreviewTime', 'Title', 'TitleUnicode', 'Artist', 'Creator', 'Source', 'Tags']); assert(now.includes('PreviewTime: 12500') && now.includes('Title:New  title') && now.includes('Artist:Nobody2')); }
});
run('every text field stays in view above the keyboard, also while the page is covered from below step by step', async c => {
  const { page } = c, { height } = page.viewportSize(); await openFile(page, long.path); const seen = async label => { const b = await on(page, label).boundingBox(), bar = await page.locator('.screen.on .cover').boundingBox(); assert(b.y >= bar.y + bar.height && b.y + b.height <= height - c.kb, `${label} at ${b.y}-${b.y + b.height}, visible to ${height - c.kb}`); };
  await page.locator('#toInfo').tap(); await sleep(420);
  for (const l of ['Tags', 'Preview', 'Artist', 'Romanised Artist', 'Title', 'Romanised Title', 'Creator', 'Source']) { await keyboard(page, 0); await on(page, l).tap(); for (const part of [.3, .7, 1]) await keyboard(page, Math.round(c.kb * part)); await seen(l); }
  await on(page, 'Tags').tap(); await seen('Tags'); await keyboard(page, 0); await back(page, 'info'); assert.strictEqual(await page.evaluate(() => document.activeElement.tagName), 'BODY');
  await openSetup(page, 0); await on(page, 'Difficulty Name').tap(); await keyboard(page, c.kb); await seen('Difficulty Name'); await keyboard(page, 0); await back(page, 'setup');
  await page.locator('#toMake').tap(); await sleep(420); await on(page, 'Difficulty Name').tap(); await keyboard(page, c.kb); await seen('Difficulty Name'); const go = await page.locator('#makeGo').boundingBox(); assert(go.y + go.height <= height - c.kb, 'the button is above the keyboard too');
});
run('7K to 4K: says how many notes go, deletes after a yes, UNDO and the old chip bring all of it back', async c => {
  const { page, T } = c; await openFile(page, set.path); const notes = () => page.evaluate(() => window.__app.song.notesOf(0).map(n => `${n.col}:${n.time}:${n.end}`)), before = await notes(), lost = before.filter(n => n[0] > 3).length;
  await openSetup(page, 0); const [x, y] = await mid(page, '4K'); await T.tap(x, y); await sleep(90); await T.tap(x, y); await sleep(60); assert.match(await text(page.locator('#ask')), new RegExp(`^${lost} notes 삭제 7K → 4K`)); assert.deepStrictEqual(await notes(), before);
  await page.locator('#askNo').tap(); assert.deepStrictEqual(await notes(), before); assert.strictEqual(await on(page, '7K').getAttribute('aria-pressed'), 'true'); await sleep(420);
  await on(page, '4K').tap(); await page.locator('#askYes').tap(); assert.deepStrictEqual(await notes(), before.filter(n => n[0] < 4)); assert.strictEqual(await on(page, '4K').getAttribute('aria-pressed'), 'true');
  await sleep(420); await on(page, '7K').tap(); assert.deepStrictEqual(await notes(), before, 'back by the chip'); await on(page, '4K').tap(); await page.locator('#askYes').tap(); await sleep(420);
  await page.locator('#setupOpen').tap(); await page.waitForSelector('#work.on'); await sleep(450); let g = await T.geo(); assert.strictEqual(Math.round(g.G.W / g.G.laneW), 4); assert(await page.locator('#undo').isEnabled());
  await T.goTo(3000); await T.tapAt(3, 3100); assert((await T.notes()).includes('3:3100')); await T.tapEl('#undo'); await T.tapEl('#undo'); assert.deepStrictEqual(await notes(), before); g = await T.geo(); assert.strictEqual(Math.round(g.G.W / g.G.laneW), 7); await T.tapEl('#redo'); assert.strictEqual((await notes()).length, before.length - lost);
  await page.locator('#workBack').tap(); await sleep(420); assert.match(await text(row(page, 0)), new RegExp(`^\\[4K\\] Hard ${before.length - lost} notes · `)); assert.strictEqual(await text(row(page, 0)), await rowText(page, 0)); const out = await exported(page); assert.strictEqual(out.list, `Hard +0 −${lost} Keys 7K → 4K`); assert.deepStrictEqual([out.set.difficulties[0].doc.chart.keys, out.set.difficulties[0].doc.chart.notes.map(n => n.col).every(l => l < 4)], [4, true]);
});
run('10K: two thumbs write in lanes 1 and 10, it plays, and goes out with ten lanes', async c => {
  const { page, T } = c; await openFile(page, set.path); await openSetup(page, 0); await on(page, '10K').tap(); assert.strictEqual(await page.locator('#ask.on').count(), 0); await page.locator('#setupOpen').tap(); await page.waitForSelector('#work.on'); await page.waitForFunction(() => window.__app.work.state().sound !== 'loading'); await sleep(420);
  const g = await T.goTo(16000), yy = g.y(16200) + 5; await T.down(1, g.x(0), yy); await sleep(10); await T.down(2, g.x(9), yy); await sleep(30); await T.up(1); await T.up(2); for (let l = 1; l < 9; l++) await T.tapAt(l, 16300);
  assert.deepStrictEqual((await T.notes()).filter(n => n.split(':')[1] > 16100), ['0:16200', '9:16200', ...[1, 2, 3, 4, 5, 6, 7, 8].map(l => `${l}:16300`)]);
  await T.tapEl('#play'); await T.playing(); await sleep(600); await T.tapEl('#stopHere'); await sleep(420); await page.locator('#workBack').tap(); await sleep(420); const out = await exported(page); assert.strictEqual(out.list, 'Hard +10 −0 Keys 7K → 10K'); assert.deepStrictEqual([...new Set(out.set.difficulties[0].doc.chart.notes.map(n => n.col))].sort(), [0, 1, 2, 3, 4, 5, 6, 7, 8, 9]);
});
run('view-only charts take HP, OD and a name, but no other key count; other modes have no settings', async c => {
  const { page } = c; await openFile(page, set.path); await openSetup(page, 3); assert.match(await text(page.locator('#setupFields .keys')), /^Keys 4 5 6 7/); assert.strictEqual(await page.locator('#setupFields .keys .head [role=img]').getAttribute('aria-label'), '소수 시각'); for (const k of [4, 7, 10]) assert(await on(page, `${k}K`).isDisabled());
  await on(page, 'OD +').tap(); await type(page, 'Difficulty Name', 'Still fractional'); await back(page, 'setup'); assert.strictEqual(await row(page, 4).locator('.gear').count(), 0); const out = await exported(page); assert.deepStrictEqual(changedLines(set.bytes, out.set), [[3, ['Version:Fraction', 'OverallDifficulty:8'], ['Version:Still fractional', 'OverallDifficulty:8.1']]]);
});
run('new blank 4K: into EDIT with it, one only however often the button is tapped, exported beside the others, deleted after a yes', async c => {
  const { page, T } = c; await openFile(page, set.path); await page.locator('#toMake').tap(); await sleep(420); await on(page, '4K').tap(); assert.strictEqual(await on(page, 'Difficulty Name').inputValue(), '4K'); assert.strictEqual(await on(page, '원본').inputValue(), '0');
  const b = await page.locator('#makeGo').boundingBox(), x = b.x + b.width * .8, y = b.y + b.height / 2; await T.tap(x, y); await sleep(100); await T.tap(x, y); await page.waitForSelector('#work.on'); await sleep(500); assert.deepStrictEqual([await page.locator('#where b').innerText(), (await T.state()).mode, await page.locator('#charts .item').count()], ['4K', 'edit', 5]);
  await page.waitForFunction(() => window.__app.work.state().sound !== 'loading'); let s = await T.settle(); assert.strictEqual(s.line, 1000, 'at the first red line'); await T.tapAt(0, 1000); await T.tapAt(3, 1100); await page.locator('#workBack').tap(); await sleep(420);
  assert.match(await text(row(page, 5)), /^\[4K\] 4K 2 notes · /); assert.strictEqual(await text(row(page, 5)), await rowText(page, 5)); { const r = await row(page, 5).boundingBox(), l = await page.locator('#charts').boundingBox(); assert(r.y >= l.y - 1 && r.y + r.height <= l.y + l.height + 1, 'the new one is in view'); }
  const out = await exported(page); assert.strictEqual(out.list, '4K 새 2 notes'); const d = out.set.difficulties[5]; assert.deepStrictEqual([out.set.zip.entries.length, d.entry.name, d.doc.info.difficulty, d.doc.info.beatmapId, d.doc.info.beatmapSetId, d.doc.chart.version, d.doc.chart.keys, d.doc.chart.notes.map(n => `${n.col}:${n.time}`)], [9, 'Nobody - Made Up  not a comment (somebody else) [4K].osu', '4K', 0, 987, 14, 4, ['0:1000', '3:1100']]); assert.deepStrictEqual(changedLines(set.bytes, out.set), []);
  await openSetup(page, 0); assert(!await page.locator('#setupRemove').isVisible()); await back(page, 'setup'); await openSetup(page, 5); await page.locator('#setupRemove').tap(); await sleep(420); assert.match(await text(page.locator('#ask')), /^4K 삭제 2 notes/); await page.locator('#askNo').tap(); await sleep(420); assert.strictEqual(await page.evaluate(() => window.__app.song.difficulties.length), 6);
  await page.locator('#setupRemove').tap(); await sleep(420); await page.locator('#askYes').tap(); await page.waitForSelector('#list.on'); await sleep(420); assert.strictEqual(await page.locator('#charts .item').count(), 5); const same = await exported(page); assert(Buffer.from(same.bytes).equals(Buffer.from(set.bytes)));
});
run('a copy has the edits and settings of now; names are suggested and checked', async c => {
  const { page, T } = c; await openFile(page, set.path); await openChart(page, 0); await T.tapAt(3, 1200); const now = await T.notes(); await sleep(420); await page.locator('#workBack').tap(); await sleep(420); await openSetup(page, 0); await on(page, 'OD +').tap(); await page.locator('#setupCopy').tap(); await sleep(420);
  assert.strictEqual(await on(page, 'Difficulty Name').inputValue(), 'Hard (copy)'); await type(page, 'Difficulty Name', 'easy'); assert(await page.locator('#makeGo').isDisabled()); assert.match(await text(page.locator('#makeFields')), /이미 있는 이름/); await type(page, 'Difficulty Name', 'Insane'); await page.locator('#makeGo').tap(); await page.waitForSelector('#work.on'); await sleep(420); assert.deepStrictEqual(await T.notes(), now);
  await page.locator('#workBack').tap(); await sleep(420); await openSetup(page, 5); assert.strictEqual(await value(page, 'OD'), 8.1); await back(page, 'setup');
  await page.locator('#toMake').tap(); await sleep(420); await on(page, '원본').selectOption({ index: 3 }); await page.locator('[data-kind=copy]').tap(); assert.strictEqual(await on(page, 'Difficulty Name').inputValue(), 'Fraction (copy)'); await page.locator('#makeGo').tap(); await sleep(100); assert(await page.locator('#list.on').isVisible(), 'nothing to edit: the list'); assert.match(await text(row(page, 6)), /^\[7K\] Fraction \(copy\) /); assert.strictEqual(await row(page, 6).locator('.lock').count(), 1);
});
run('a set of other modes only gets a mania chart', async c => {
  const { page, T } = c, bytes = zip.writeZip(null, new Map(), [6, 8].map(i => zip.openOsz(long.bytes).zip.entries[i]).map(e => ({ name: e.name, data: zip.readEntry(e) }))); await page.setInputFiles('#file', { name: 'std.osz', mimeType: '', buffer: Buffer.from(bytes) }); await page.waitForSelector('#list.on'); await sleep(420);
  await page.locator('#toMake').tap(); await sleep(420); assert.strictEqual(await on(page, '7K').getAttribute('aria-pressed'), 'true'); await page.locator('#makeGo').tap(); await page.waitForSelector('#work.on'); await page.waitForFunction(() => window.__app.work.state().sound === 'ok'); await sleep(420); await T.tapAt(6, 1100); assert.deepStrictEqual(await T.notes(), ['6:1100']);
});
run('double taps on the list, a gear and a chart change nothing; row and gear lie apart', async c => {
  const { page, T } = c, clean = () => page.evaluate(() => window.__app.song.changed), twice = async (x, y) => { await T.tap(x, y); await sleep(110); await T.tap(x, y); await sleep(480); }; await openFile(page, set.path); await sleep(420);
  await page.evaluate(() => { window.__ev = []; for (const t of ['pointerdown', 'click']) addEventListener(t, e => window.__ev.push([t, e.pointerId, Math.round(e.timeStamp), Math.round(performance.now()), Math.round(e.clientX), Math.round(e.clientY), e.target.id || e.target.className || e.target.tagName]), true); });
  for (let n = 0; n < 4; n++) {
    const o = await row(page, n).locator('.open').boundingBox(), g = await row(page, n).locator('.gear').boundingBox(); assert(g.width >= 48 && g.height >= 48 && o.height >= 48 && g.x - (o.x + o.width) >= 8, JSON.stringify([o, g])); assert(page.viewportSize().width - g.x - g.width <= 4, 'nearly up to the edge, as the row is');
    await twice(g.x + g.width / 2, g.y + g.height / 2); assert(await page.locator('#setup.on').isVisible()); assert(!await clean()); await back(page, 'setup');
    for (const f of [.1, .5, .97]) { await twice(o.x + o.width * f, o.y + o.height / 2); assert(await page.locator('#work.on').isVisible()); assert(!await clean(), `row ${n} at ${f} ${JSON.stringify(await page.evaluate(() => window.__ev.slice(-5)))}`); assert.strictEqual((await T.state()).mode, 'edit'); await page.locator('#workBack').tap(); await sleep(420); }
  }
}, alone);
run('names that two difficulties of the file share are not changed, and only the one that is renamed', async c => {
  const { page } = c; await openFile(page, long.path); assert.deepStrictEqual(await page.locator('#charts .item b').allInnerTexts().then(l => l.slice(2, 4)), ['[7K]\u00a0Hard', '[7K]\u00a0hard']);
  const out = await exported(page); assert(Buffer.from(out.bytes).equals(Buffer.from(long.bytes)));
  await openSetup(page, 3); await type(page, 'Difficulty Name', 'Harder'); await back(page, 'setup'); assert.deepStrictEqual(await page.locator('#charts .item b').allInnerTexts().then(l => l.slice(2, 4)), ['[7K]\u00a0Hard', '[7K]\u00a0Harder']); await openSetup(page, 3); await page.locator('#setupFields .undo').first().tap(); assert.strictEqual(await page.evaluate(() => window.__app.song.nameOf(3)), 'hard');
});
run('closed in the middle of typing: all of it is there again, and the row at home has the new title', async c => {
  const { page, context } = c; await openFile(page, set.path); await openSetup(page, 1); await on(page, '5K').tap(); await page.locator('#askYes').tap(); await sleep(420); await on(page, 'HP −').tap(); await back(page, 'setup'); await page.locator('#toMake').tap(); await sleep(420); await on(page, '6K').tap(); await page.locator('#makeGo').tap(); await page.waitForSelector('#work.on'); await sleep(420); await page.locator('#workBack').tap(); await sleep(420);
  await page.locator('#toInfo').tap(); await sleep(420); await type(page, 'Title', '닫히기 직전'); await page.close({ runBeforeUnload: false });
  const d = await open(browser, { context }); await d.page.waitForSelector('#kept .item'); assert.match(await text(d.page.locator('#kept .item')), /^닫히기 직전 아무개 \d+\/\d+ \d\d:\d\d$/); await d.page.locator('#kept .item').tap(); await d.page.waitForSelector('#list.on'); await sleep(420);
  assert.deepStrictEqual(await d.page.evaluate(() => { const { song: s } = window.__app; return [s.info.get('titleUnicode').value, s.keys(1).value, s.settings(1).get('hp').value, s.difficulties.length, s.nameOf(s.difficulties[5].entry.index)]; }), ['닫히기 직전', 5, 7.9, 6, '6K']); assert.deepStrictEqual(d.errors, []);
});
run('the practice song has the settings too, and is kept from the first of them on', async c => {
  const { page, context } = c; await page.locator('#demo').tap(); await page.waitForSelector('#work.on'); await sleep(420); await page.locator('#workBack').tap(); await sleep(420); await openSetup(page, 0); await on(page, 'OD +').tap(); await sleep(400); await back(page, 'setup'); const out = await exported(page); assert.strictEqual(out.list, '7K Practice OD 8.0 → 8.1'); assert.strictEqual(out.facts, '');
  await page.close(); const d = await open(browser, { context }); await d.page.waitForSelector('#kept .item'); assert.match(await text(d.page.locator('#kept .item')), /^연습곡 \d+\/\d+ \d\d:\d\d$/);
});

const press = async (T, list, gap) => { for (const [id, x, y] of list) { await T.down(id, x, y); await sleep(gap); } };
run('− and + take taps that smear and thumbs that overlap, and no finger that goes on its way', async c => {
  const { page, T } = c; await openFile(page, set.path); await openSetup(page, 0); const [x, y] = await mid(page, 'OD +'), [mx, my] = await mid(page, 'HP −'); let od = 8, hp = 8;
  const is = async why => assert.deepStrictEqual([await value(page, 'OD'), await value(page, 'HP')], [Math.round(od * 10) / 10, Math.round(hp * 10) / 10], why);
  for (const [dx, dy] of [[9, 0], [0, 12], [-10, 10], [0, -14]]) { await T.down(1, x, y); await T.glide(1, x, y, x + dx, y + dy, 3); await T.up(1); od += .1; await is(`smeared by ${dx}, ${dy}`); }
  for (const [dx, dy] of [[0, 30], [25, 0]]) { await T.down(1, x, y); await T.glide(1, x, y, x + dx, y + dy, 5); await T.glide(1, x + dx, y + dy, x, y, 5); await T.up(1); await is(`went ${dx}, ${dy}`); }
  for (let i = 0; i < 4; i++) { await press(T, [[1, mx, my], [2, x, y]], 25); await T.up(1); await sleep(15); await T.up(2); od += .1; hp -= .1; await is(`both thumbs, ${i}`); await sleep(20); }
  await press(T, [[1, x - 6, y], [2, x + 6, y]], 25); await T.up(1); await T.up(2); od += .2; await is('both on one button');
  await T.down(1, x, y); await T.send('touchCancel', []); T.pts.clear(); await sleep(60); await is('taken away');
  await on(page, 'OD +').focus(); await page.keyboard.press('Enter'); od += .1; await is('by the keyboard');
}, alone);
run('a thumb that scrolls in an arc over a slider changes nothing and scrolls; back where it landed is the value from before', async c => {
  const { page, T } = c, { width } = page.viewportSize(); await page.setViewportSize({ width, height: width === 384 ? 492 : 338 }); await openFile(page, set.path); await page.evaluate(() => { const { song } = window.__app; song.settings(0).set('od', 7.3); }); await openSetup(page, 0);
  const list = page.locator('#setup .scroll'), most = await list.evaluate(e => e.scrollHeight - e.clientHeight);
  const arc = async (which, points) => { const t = await number(page, which).locator('.track').boundingBox(), x = t.x + t.width * .3, y = t.y + t.height / 2; await T.down(1, x, y); let from = [0, 0]; for (const to of points) { await T.glide(1, x + from[0], y + from[1], x + to[0], y + to[1], 6); from = to; } await sleep(60); const v = await value(page, which); await T.up(1); await sleep(80); assert.strictEqual(await value(page, which), v, 'lifting changes nothing'); return v; };
  for (const which of ['HP', 'OD']) for (const [name, points] of Object.entries({ arc: [[20, 18], [42, 50], [63, 89]], flat: [[10, 0], [10, 100]], up: [[-12, 0], [-20, -60], [-26, -120]], far: [[60, 4], [70, 110]] })) {
    const up = points.at(-1)[1] < 0; await list.evaluate((e, y) => { e.scrollTop = y; }, up ? 0 : most); await number(page, which).locator('.track').evaluate(e => e.scrollIntoView({ block: 'center' })); const before = await list.evaluate(e => e.scrollTop);
    assert.strictEqual(await arc(which, points), which === 'HP' ? 8 : 7.3, `${which} ${name}`); const now = await list.evaluate(e => e.scrollTop); if (up ? before < most - 5 : before > 5) assert(up ? now > before : now < before, `${which} ${name}: from ${before} to ${now}`);
  }
  // a drag, and there and back again: also from a value between two steps
  await number(page, 'HP').locator('.track').evaluate(e => e.scrollIntoView({ block: 'center' })); const w = (await number(page, 'HP').locator('.track').boundingBox()).width;
  assert.strictEqual(await arc('HP', [[8 + w * .1, 3]]), 9); assert.strictEqual(await arc('HP', [[-60, 0], [0, 0]]), 9); assert.strictEqual(await arc('HP', [[60, 0], [-5, 0]]), 9);
  const odd = new TextDecoder().decode(zip.readEntry(zip.openOsz(set.bytes).zip.entries[0])).replace('OverallDifficulty:8', 'OverallDifficulty:7.35');
  await page.setViewportSize({ width, height: 700 }); await sleep(420); await back(page, 'setup'); await page.locator('#listBack').tap(); await sleep(420); await page.setInputFiles('#file', { name: 'odd.osz', mimeType: '', buffer: Buffer.from(zip.writeZip(null, new Map(), [{ name: 'a.osu', data: new TextEncoder().encode(odd) }])) }); await page.waitForSelector('#list.on'); await sleep(420); await openSetup(page, 0);
  assert.strictEqual(await arc('OD', [[70, 0], [0, 0]]), 7.35); assert.strictEqual(await arc('OD', [[-70, 0], [4, 0]]), 7.35); assert.strictEqual(await page.evaluate(() => window.__app.song.changed), false);
});
run('UNDO and REDO of a key count with the other thumb on the chart: no note without a lane, and the view stays', async c => {
  const { page, T } = c; await openFile(page, set.path); await openSetup(page, 0); await on(page, '10K').tap(); await page.locator('#setupOpen').tap(); await page.waitForSelector('#work.on'); await page.waitForFunction(() => window.__app.work.state().sound !== 'loading'); await sleep(420);
  const before = await T.notes(); let g = await T.goTo(16000); const u = await page.locator('#undo').boundingBox(), r = await page.locator('#redo').boundingBox(), hit = b => [b.x + b.width / 2, b.y + b.height / 2];
  await T.down(1, g.x(9), g.y(16200) + 5); await sleep(20); await T.down(2, ...hit(u)); await sleep(30); await T.up(2); await sleep(30); await T.up(1); await sleep(60);
  assert.deepStrictEqual([await T.notes(), await page.evaluate(() => window.__app.song.keys(0).value), (await T.settle()).line], [before, 7, 16000]);
  g = await T.geo(); await T.down(1, g.x(3), g.y(16200) + 5); await sleep(20); await T.down(2, ...hit(r)); await sleep(30); await T.up(2); await sleep(30); await T.up(1); await sleep(60);
  assert.deepStrictEqual([await T.notes(), await page.evaluate(() => window.__app.song.keys(0).value), (await T.settle()).line], [before, 10, 16000]);
  await T.tapEl('#play'); await T.playing(); await T.tapEl('#stopHere'); await sleep(420);
  // the other way round a hundred notes come and go
  await page.evaluate(() => { const { song } = window.__app; song.setKeys(0, 7); song.setKeys(0, 4); window.__app.work.invalidate(); }); await T.goTo(16000); await T.tapEl('#undo'); assert.strictEqual((await T.settle()).line, 16000); await T.tapEl('#redo'); assert.strictEqual((await T.settle()).line, 16000);
});
run('notes gone with their lanes come back by the chip after a visit and an edit', async c => {
  const { page, T, context } = c; await openFile(page, set.path); const notes = p => p.evaluate(() => window.__app.song.notesOf(0).map(n => `${n.col}:${n.time}:${n.end}`)), before = await notes(page);
  await openSetup(page, 0); await on(page, '4K').tap(); await page.locator('#askYes').tap(); await sleep(420); await page.locator('#setupOpen').tap(); await page.waitForSelector('#work.on'); await sleep(420); await T.goTo(16000); await T.tapAt(1, 16200); await sleep(700); await page.close();
  const d = await open(browser, { context }); await d.page.waitForSelector('#kept .item'); await d.page.locator('#kept .item').tap(); await d.page.waitForSelector('.screen.on'); await sleep(420); if (await d.page.locator('#work.on').count()) { await d.page.locator('#workBack').tap(); await sleep(420); }
  await openSetup(d.page, 0); await on(d.page, '7K').tap(); assert.deepStrictEqual((await notes(d.page)).filter(n => n !== '1:16200:null'), before); assert.strictEqual((await notes(d.page)).length, before.length + 1); await back(d.page, 'setup'); const out = await exported(d.page); assert.strictEqual(out.list, 'Hard +1 −0'); assert.deepStrictEqual(d.errors, []);
});
run('a 4K copy of a 7K in four taps; the name is typed over at once', async c => {
  const { page } = c; await openFile(page, set.path); const n = await page.evaluate(() => { const l = window.__app.song.notesOf(0); return [l.length, l.filter(x => x.col > 3).length]; });
  await openSetup(page, 0); await page.locator('#setupCopy').tap(); await sleep(420); assert.strictEqual(await on(page, '7K').getAttribute('aria-pressed'), 'true'); assert(!(await text(page.locator('#makeFields .keys'))).includes('−'));
  await on(page, '4K').tap(); assert(( await text(page.locator('#makeFields .keys'))).includes(`−${n[1]} notes`), await text(page.locator('#makeFields .keys')));
  const input = on(page, 'Difficulty Name'); await input.tap(); await page.keyboard.type('N'); assert.strictEqual(await input.inputValue(), 'N', 'typing replaces the suggested name'); await page.keyboard.type('ew'); await page.keyboard.press('Enter'); await sleep(60); await input.tap(); await page.keyboard.press('End'); await page.keyboard.type('!'); assert.strictEqual(await input.inputValue(), 'New!', 'but no name of one\'s own'); await page.keyboard.press('Enter');
  await page.locator('#makeGo').tap(); await page.waitForSelector('#work.on'); await sleep(420); assert.strictEqual(await page.locator('#ask.on').count(), 0); assert.deepStrictEqual(await page.evaluate(() => { const { song } = window.__app, i = song.difficulties[5].entry.index; return [song.keys(0).value, song.notesOf(0).length, song.keys(i).value, song.notesOf(i).length, song.nameOf(i)]; }), [7, n[0], 4, n[0] - n[1], 'New!']);
  await page.locator('#workBack').tap(); await sleep(420); await openSetup(page, 3); await page.locator('#setupCopy').tap(); await sleep(420); assert.strictEqual(await page.locator('#makeFields .keys').isVisible(), false, 'its keys cannot be changed');
});
run('Tags: every line is in view, as high as the text, one line in the file', async c => {
  const { page } = c; await openFile(page, set.path); await page.locator('#toInfo').tap(); await sleep(420); const tags = on(page, 'Tags'), whole = () => tags.evaluate(e => [e.scrollHeight <= e.clientHeight + 1, e.offsetHeight]);
  const [ok, one] = await whole(); assert(ok); const words = Array.from({ length: 60 }, (_, i) => `word${i}`).join(' '); await type(page, 'Tags', ''); await page.keyboard.insertText(words.replace('word3 ', 'word3\r\n').replace('word9 ', 'word9\n')); assert.strictEqual(await tags.inputValue(), words); const [all, high] = await whole(); assert(all && high > 3 * one, `${one} → ${high}`);
  await keyboard(page, c.kb); const caret = () => tags.evaluate(e => { const b = e.getBoundingClientRect(), l = document.querySelector('.screen.on .scroll').getBoundingClientRect(); return [Math.round(b.bottom - l.bottom), Math.round(l.top - b.top)]; }); assert((await caret())[0] <= 1, 'the end, where the caret is, is above the keyboard');
  await page.keyboard.press('ControlOrMeta+Home'); await page.keyboard.type('x'); assert((await caret())[1] <= 1, 'and so is the start'); assert.strictEqual(await tags.inputValue(), 'x' + words);
  await page.keyboard.press('Enter'); await keyboard(page, 0); assert.strictEqual(await page.evaluate(() => document.activeElement.tagName), 'BODY'); assert.strictEqual(await tags.inputValue(), 'x' + words, 'Enter writes nothing');
  assert.deepStrictEqual(await page.evaluate(() => ['contextmenu', 'selectstart'].map(t => { const e = new Event(t, { bubbles: true, cancelable: true }); document.querySelector('#infoFields textarea').dispatchEvent(e); return e.defaultPrevented; })), [false, false]);
  await back(page, 'info'); const out = await exported(page), diff = changedLines(set.bytes, out.set); assert(diff.length > 1); for (const [, was, now] of diff) assert.deepStrictEqual([was.length, now], [1, [`Tags:x${words}`]]);
  await page.locator('#toInfo').tap(); await sleep(420); assert((await whole())[0], 'right from the start'); await page.locator('#infoFields .field:has(textarea) .undo').tap(); assert.strictEqual((await whole())[1], one);
});
const refuse = page => page.evaluate(() => { const real = IDBObjectStore.prototype.put; window.__real = () => { IDBObjectStore.prototype.put = real; }; IDBObjectStore.prototype.put = () => { throw new DOMException('no', 'QuotaExceededError'); }; });
run('while nothing can be kept every screen says so, home gives back the song in memory, and the next chance keeps it', async c => {
  const { page, context } = c, mark = () => page.locator('.screen.on [data-unkept]').first(); await openFile(page, set.path); await sleep(200); assert.strictEqual(await mark().innerText(), '');
  await refuse(page); await openSetup(page, 0); await on(page, 'OD +').tap(); await sleep(700); const said = await mark().innerText(); assert(said.length > 0);
  const fits = async () => { const [m, h] = await Promise.all([mark().boundingBox(), page.locator('.screen.on h1').boundingBox()]); assert(m.x + m.width <= page.viewportSize().width && h.y + h.height <= m.y + 1 && m.height < 36 && h.height < 60, JSON.stringify([m, h])); };
  await fits(); await back(page, 'setup'); for (const to of ['info', 'make']) { await page.locator(to === 'info' ? '#toInfo' : '#toMake').tap(); await sleep(420); assert.strictEqual(await mark().innerText(), said); await fits(); await back(page, to); }
  await page.locator('#listBack').tap(); await page.waitForSelector('#kept .item'); await sleep(420); await page.locator('#kept .item').tap(); await page.waitForSelector('#list.on'); assert.strictEqual(await page.evaluate(() => window.__app.song.settings(0).get('od').value), 8.1, 'not the old state'); await sleep(420);
  // the page goes away while it still fails: another storage has it
  await page.evaluate(() => dispatchEvent(new Event('pagehide'))); assert(await page.evaluate(() => Object.keys(localStorage).length > 0)); await page.evaluate(() => window.__real()); await page.locator('#listBack').tap(); await sleep(420); assert.strictEqual(await page.locator('[data-unkept]').evaluateAll(l => l.map(e => e.textContent).join('')), '');
  await page.close(); const d = await open(browser, { context }); await d.page.waitForSelector('#kept .item'); await d.page.locator('#kept .item').tap(); await d.page.waitForSelector('#list.on'); assert.strictEqual(await d.page.evaluate(() => window.__app.song.settings(0).get('od').value), 8.1); assert.deepStrictEqual([d.errors, await d.page.locator('#kept .item').count()], [[], 1]);
  c.errors.splice(0, c.errors.length, ...c.errors.filter(e => !/QuotaExceeded/.test(e)));
});
run('closed while nothing could be written: the spare copy has it', async c => {
  const { page, context } = c; await openFile(page, set.path); await sleep(200); await refuse(page); await page.evaluate(() => { const { song, keeper } = window.__app; song.settings(0).set('od', 9.4); keeper.edited(); }); await sleep(700); await page.close({ runBeforeUnload: false });
  const d = await open(browser, { context }); await d.page.waitForSelector('#kept .item'); await d.page.locator('#kept .item').tap(); await d.page.waitForSelector('#list.on'); assert.strictEqual(await d.page.evaluate(() => window.__app.song.settings(0).get('od').value), 9.4); c.errors.length = 0;
});
run('the very first change of the practice song is kept though the page goes in the same moment', async c => {
  const { page, context } = c; await page.locator('#demo').tap(); await page.waitForSelector('#work.on'); await sleep(420);
  await page.evaluate(() => { const { song, keeper } = window.__app; song.settings(song.difficulties[0].entry.index).set('od', 9.1); keeper.edited(); dispatchEvent(new Event('pagehide')); indexedDB.open = () => { throw new Error('gone'); }; }); const spare = await page.evaluate(() => JSON.stringify({ ...localStorage })); await page.close({ runBeforeUnload: false });
  // as if the page had gone before the database had any of it
  const d = await open(browser, { context }); await d.page.waitForSelector('#kept .item'); await d.page.evaluate(async spare => { const db = window.__app.store.db, t = db.transaction(['files', 'sessions'], 'readwrite'); t.objectStore('files').clear(); t.objectStore('sessions').clear(); await new Promise(r => { t.oncomplete = r; }); Object.assign(localStorage, JSON.parse(spare)); }, spare); await d.page.reload(); await d.page.waitForSelector('#kept .item');
  assert.strictEqual(await d.page.locator('#kept .item').count(), 1); await d.page.locator('#kept .item').tap(); await d.page.waitForFunction(() => window.__app.song); await sleep(420); assert.strictEqual(await d.page.evaluate(() => { const { song } = window.__app; return song.settings(song.difficulties[0].entry.index).get('od').value; }), 9.1); assert.deepStrictEqual(d.errors, []);
});
run('two pages on one song: the changes of both are there afterwards', async c => {
  const { page, context } = c; await openFile(page, set.path); await openSetup(page, 0); await on(page, 'OD +').tap(); await sleep(700);
  const take = async p => { await p.waitForSelector('#kept .item'); await p.locator('#kept .item').first().tap(); await p.waitForSelector('#list.on'); }, d = await open(browser, { context }); await take(d.page);
  const set_ = (p, hp) => p.evaluate(hp => { const { song, keeper } = window.__app; song.settings(0).set('hp', hp); keeper.edited(); }, hp);
  await set_(d.page, 3); await sleep(700); await set_(page, 4); await sleep(700); await set_(d.page, 3.5); await sleep(700); await set_(page, 4.5); await sleep(700); await page.close(); await d.page.close();
  const e = await open(browser, { context }); await e.page.waitForSelector('#kept .item'); assert.strictEqual(await e.page.locator('#kept .item').count(), 2); const found = [];
  for (const n of [0, 1]) { await e.page.locator('#kept .item').nth(n).tap(); await e.page.waitForSelector('#list.on'); found.push(await e.page.evaluate(() => { const s = window.__app.song.settings(0); return [s.get('od').value, s.get('hp').value].join(); })); await sleep(420); await e.page.locator('#listBack').tap(); await e.page.waitForSelector('#home.on'); await sleep(420); }
  assert.deepStrictEqual(found.sort(), ['8.1,3.5', '8.1,4.5']); assert.deepStrictEqual([e.errors, d.errors], [[], []]);
});
run('a song whose file another page has dropped to make room is kept whole again with its next edit', async c => {
  const { page, context } = c; await openFile(page, set.path);
  await page.evaluate(async () => { const t = window.__app.store.db.transaction(['files', 'sessions'], 'readwrite'); t.objectStore('files').clear(); t.objectStore('sessions').clear(); await new Promise(r => { t.oncomplete = r; }); });
  await openSetup(page, 0); await on(page, 'OD +').tap(); await sleep(700); await page.close();
  const d = await open(browser, { context }); await d.page.waitForSelector('#kept .item'); await d.page.locator('#kept .item').first().tap(); await d.page.waitForSelector('#list.on');
  assert.strictEqual(await d.page.evaluate(() => window.__app.song.settings(0).get('od').value), 8.1); assert.deepStrictEqual(d.errors, []);
});

await pool(jobs, 5); await pool(alone, 1);
await browser.close(); await closeCore(); finish();
