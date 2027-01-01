// Pictures of every screen at two sizes, and a check that no text is cut off.
import { closeCore, core, longOsz, sampleOsz } from './fixtures.mjs';
import { assert, back, chromium, finish, keyboard, open, openChart, openFile, openSetup, sleep, SHOTS, test, type } from './lib.mjs';

// Pushed-together names end in dots on purpose. Everything else must fit: into its box, a word on a button into the button.
const DOTS = '#where b, #kept b, #kept .artist, .cover h1, .cover .by, .slim, #charts b';
const cut = page => page.evaluate(DOTS => {
  const bad = [], range = document.createRange();
  for (const e of document.querySelectorAll('.screen.on *, .over.on *, #sound.on *')) {
    if (!e.offsetParent || ['TEXTAREA', 'SELECT', 'OPTION', 'INPUT', 'svg'].includes(e.tagName)) continue;
    const r = e.getBoundingClientRect();
    if (e.children.length === 0 && e.textContent && !e.closest(DOTS)) {
      range.selectNodeContents(e); const t = range.getBoundingClientRect(), box = (e.closest('button, label') ?? e).getBoundingClientRect();
      const lean = e.closest('.val strong') ? 4 : 1; if (t.left < box.left - lean || t.right > box.right + 1 || t.left < 0 || t.right > innerWidth) bad.push(`${e.id || e.className || e.tagName}: ${e.textContent}`);
    }
    if (parseFloat(getComputedStyle(e).fontSize) < 12.5 && e.textContent) bad.push(`${e.id || e.className} is written small`);
    if (e.tagName === 'BUTTON' || e.tagName === 'LABEL') { if (r.height < 43.5 || r.width < (innerWidth < 360 && e.closest('.row.set') ? 36.5 : 43.5)) bad.push(`${e.id || e.textContent} is ${r.width.toFixed(1)}x${r.height.toFixed(1)}`); if (r.right > innerWidth + (e.id === 'demo' ? 20 : 1)) bad.push(`${e.id} leaves the screen`); }
  }
  if (document.documentElement.scrollWidth > innerWidth || scrollY) bad.push('page scrolls');
  for (const e of document.querySelectorAll('.screen.on .scroll, .over.on .scroll')) { e.scrollLeft = 99; if (e.scrollLeft) bad.push(`${e.id} scrolls sideways by ${e.scrollLeft}`); e.scrollLeft = 0; }
  return bad;
}, DOTS);
const on = (page, label) => page.locator('.screen.on').getByLabel(label, { exact: true });
const { zip } = await core();
const browser = await chromium.launch();
const file = await sampleOsz('shots 긴 이름의 지어낸 곡 모음 (Hard Easy).osz');
await Promise.all([[384, 722, 3.75], [320, 568, 2]].map(([width, height, dpr]) => test(`screens at ${width}x${height}`, async () => {
  const { page, T, errors, context } = await open(browser, { width, height, dpr, host: 'saves' }), problems = [];
  const shot = async name => { await sleep(250); await page.screenshot({ path: `${SHOTS}/${width}-${name}.png` }); for (const p of await cut(page)) problems.push(`${name}: ${p}`); };
  await shot('1-home'); await T.tapEl('#home [data-sound]'); await shot('1-home-sound'); await sleep(200); await T.tapEl('#home [data-sound]');
  await page.setInputFiles('#file', { name: 'x.osz', mimeType: '', buffer: Buffer.from('not a zip at all') }); await sleep(300); await shot('2-broken');
  await openFile(page, file.path); await shot('3-list');
  await openChart(page); await shot('4-edit');
  let g = await T.geo(); await T.tapAt(2, 1100); await T.tapAt(5, 1300); await T.tapAt(0, 1000);
  await T.down(1, g.x(4), g.y(1100) + 5); await sleep(260); await T.glide(1, g.x(4), g.y(1100) + 5, g.x(4), g.y(1500), 6); await T.down(2, g.x(6), g.y(1700)); await sleep(60);
  await shot('5-edit-long'); await T.up(1); await T.up(2); await T.settle();
  await T.pinch([90, height * .3], [290, height * .5], [170, height * .36], [220, height * .42]); await T.settle(); await shot('6-edit-out');
  await page.evaluate(() => { const v = window.__app.work.cur.open.view; v.ppb = 176; window.__app.work.invalidate(); });
  await T.tapEl('#workExport'); await sleep(300); await shot('7-export'); await page.locator('#sheetSave').tap(); await sleep(300); await shot('8-exported'); await page.locator('#sheetClose').tap();
  await T.goTo(8000); await T.tapEl('#play'); await page.waitForSelector('#work.play'); await sleep(900); await shot('9-play');
  await T.tapEl('#sv'); await shot('9-play-sv'); await T.tapEl('#work [data-sound]'); await shot('10-play-sound'); await T.tapEl('#sv'); await T.tapEl('#stopHere'); await sleep(420); await T.tapEl('#work [data-sound]');
  await page.locator('#workBack').tap(); await page.locator('#charts .item').nth(3).tap(); await sleep(300); g = await T.geo(); await T.tap(g.x(3), g.G.top + 100); await sleep(60); await shot('11-view-only');
  await page.locator('#work [data-report]').tap(); await shot('12-report'); await page.locator('#reportClose').tap();
  await page.locator('#workBack').tap(); await sleep(420); await page.locator('#listBack').tap(); await sleep(300); await shot('13-home-kept');
  await page.locator('#demo').tap(); await page.waitForSelector('#work.on'); await page.waitForFunction(() => window.__app.work.state().sound !== 'loading'); await T.goTo(20000); await shot('14-demo');
  await T.goTo(26000); await T.tapEl('#play'); await page.waitForSelector('#work.play'); await sleep(2500); await shot('15-demo-play');
  assert.deepStrictEqual(problems, []); assert.deepStrictEqual(errors, []);
  await context.close();
})));
const long = await longOsz('まったく存在しない長い曲名 - made up by somebody else (2026).osz');
await Promise.all([[384, 722, 3.75, 300], [320, 568, 2, 250]].map(([width, height, dpr, keys]) => test(`settings at ${width}x${height}`, async () => {
  const { page, T, errors, context } = await open(browser, { width, height, dpr, host: 'saves' }), problems = [];
  const shot = async name => { await sleep(250); await page.screenshot({ path: `${SHOTS}/${width}-${name}.png` }); for (const p of await cut(page)) problems.push(`${name}: ${p}`); };
  await openFile(page, long.path); await shot('20-list-long');
  await openSetup(page, 0); await shot('21-setup');
  await type(page, 'Difficulty Name', '終わりのない譜面 ~somebody else~'); await page.keyboard.press('Enter');
  await page.locator('.screen.on').getByLabel('10K').tap(); for (const l of ['HP −', 'OD +', 'OD +', 'OD +', 'OD +', 'OD +']) await page.locator('.screen.on').getByLabel(l).tap();
  await shot('22-setup-changed'); await type(page, 'Difficulty Name', 'HARD'); await keyboard(page, keys); await shot('23-setup-taken'); await type(page, 'Difficulty Name', '終わりのない譜面 ~somebody else~'); await page.keyboard.press('Enter'); await keyboard(page, 0);
  await back(page, 'setup'); await openSetup(page, 1); await page.locator('.screen.on').getByLabel('4K').tap(); await shot('24-keys-ask'); await page.locator('#askYes').tap(); await sleep(420); await back(page, 'setup');
  await openSetup(page, 4); await shot('25-setup-view-only'); await back(page, 'setup'); await openSetup(page, 5); await shot('26-setup-sliders'); await back(page, 'setup');
  await openChart(page, 0); await T.goTo(6000); await T.tapAt(9, 6300); await T.tapAt(8, 6400); await shot('27-edit-10k'); await T.tapEl('#play'); await page.waitForSelector('#work.play'); await sleep(900); await shot('28-play-10k'); await T.tapEl('#stopHere'); await page.locator('#workBack').tap(); await sleep(420);
  await page.locator('#toInfo').tap(); await sleep(420); await shot('29-info'); await page.locator('.place').tap(); await type(page, 'Romanised Title', 'Dokonimo nai kyoku'); await type(page, 'Source', '작은 게임'); const tags = page.locator('.screen.on').getByLabel('Tags', { exact: true }); await tags.tap(); await page.keyboard.press('End'); await page.keyboard.type(' stamina'); await keyboard(page, keys); await shot('30-info-typing');
  await page.keyboard.press('Enter'); await keyboard(page, 0); await shot('31-info-changed'); await back(page, 'info');
  await page.locator('#toMake').tap(); await sleep(420); await page.locator('.screen.on').getByLabel('4K').tap(); await shot('32-make'); await type(page, 'Difficulty Name', 'hard'); await keyboard(page, keys); await shot('33-make-typing'); await page.keyboard.press('Enter'); await keyboard(page, 0); await page.locator('#makeFields .undo').tap();
  await page.locator('#makeGo').tap(); await page.waitForSelector('#work.on'); await sleep(450); let t = 1000; for (const l of [0, 2, 1, 3, 0, 1]) { await T.tapAt(l, t); t += 100; } await shot('34-edit-4k-new'); await page.locator('#workBack').tap(); await sleep(420);
  await page.locator('#toMake').tap(); await sleep(420); await page.locator('[data-kind=copy]').tap(); await on(page, '원본').selectOption({ index: 0 }); await on(page, '5K').tap(); await shot('35-make-copy'); await back(page, 'make'); await page.locator('#charts').evaluate(e => { e.scrollTop = 0; }); await shot('36-list-changed');
  await openChart(page, 1); await T.goTo(6000); await shot('37-edit-4k'); await T.tapEl('#play'); await page.waitForSelector('#work.play'); await sleep(900); await shot('38-play-4k'); await T.tapEl('#stopHere'); await page.locator('#workBack').tap(); await sleep(420);
  await page.locator('#listExport').tap(); await sleep(420); await shot('39-export-changes'); await page.locator('#sheetSave').tap(); await sleep(400); assert.match(await page.locator('#sheetState').innerText(), /^내보냄/); await page.locator('#sheetClose').tap(); await sleep(420);
  await page.locator('#charts .item').last().locator('.gear').tap(); await sleep(420); await shot('40-setup-made'); await page.locator('#setupRemove').tap(); await shot('41-remove-ask'); await sleep(420); await page.locator('#askNo').tap(); await sleep(420); await back(page, 'setup'); await page.locator('#listBack').tap(); await sleep(400); await shot('42-home-kept');
  // nothing can be kept: said on every screen, also beside the longest heading; and tags of many lines
  await page.evaluate(() => { IDBObjectStore.prototype.put = () => { throw new DOMException('no', 'QuotaExceededError'); }; }); await page.locator('#kept .item').first().tap(); await page.waitForSelector('#work.on'); await sleep(420); await page.locator('#workBack').tap(); await sleep(420);
  await page.locator('#toInfo').tap(); await sleep(420); await type(page, 'Tags', 'made up tags that go on and on 지어낸 태그 とても長い wordwithoutanyspaceinitwhichhastobebrokensomewhere and a few more of them'); await page.keyboard.press('Enter'); await sleep(900); await shot('43-info-unkept'); await on(page, 'Tags').scrollIntoViewIfNeeded(); await shot('44-info-tags'); await back(page, 'info');
  await openSetup(page, 0); await shot('45-setup-unkept'); await back(page, 'setup'); await page.locator('#toMake').tap(); await sleep(420); await shot('46-make-unkept'); errors.splice(0, errors.length, ...errors.filter(e => !/QuotaExceeded/.test(e)));
  // the storyboard cannot go along
  const text = t => new TextEncoder().encode(t), osu = 'osu file format v14\r\n\r\n[General]\r\nAudioFilename: a.mp3\r\nMode: 3\r\n\r\n[Metadata]\r\nTitle:One\r\nArtist:Nobody\r\nCreator:me\r\nVersion:7K\r\n\r\n[Difficulty]\r\nCircleSize:7\r\n\r\n[TimingPoints]\r\n0,400,4,1,0,50,1,0\r\n\r\n[HitObjects]\r\n';
  await back(page, 'make'); await page.locator('#listBack').tap(); await sleep(420); await page.setInputFiles('#file', { name: 'board.osz', mimeType: '', buffer: Buffer.from(zip.writeZip(null, new Map(), [['a.osu', osu], ['Nobody - One (me).osb', '[Events]'], ['Nobody - Two (me).osb', '[Events]']].map(([name, t]) => ({ name, data: text(t) })))) }); await page.waitForSelector('#list.on'); await sleep(420);
  await page.locator('#toInfo').tap(); await sleep(420); await type(page, 'Romanised Title', 'Two'); await back(page, 'info'); await page.locator('#listExport').tap(); await sleep(400); assert.match(await page.locator('#sheetFacts').innerText(), /스토리보드/); await shot('47-export-storyboard');
  assert.deepStrictEqual(problems, []); assert.deepStrictEqual(errors, []);
  await context.close();
})));
await browser.close(); await closeCore(); finish();
