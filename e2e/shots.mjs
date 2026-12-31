// Pictures of every screen at two sizes, and a check that no text is cut off.
import { closeCore, sampleOsz } from './fixtures.mjs';
import { assert, chromium, finish, open, openChart, openFile, sleep, SHOTS, test } from './lib.mjs';

const cut = page => page.evaluate(() => {
  const bad = [];
  for (const e of document.querySelectorAll('.screen.on *, #sheet.on *')) {
    if (!e.offsetParent || e.closest('#where b, .item b, .diff b, h1, .lanes') || e.tagName === 'TEXTAREA' || e.tagName === 'svg') continue;
    if (e.children.length === 0 && e.textContent && e.scrollWidth > e.clientWidth + 1 && getComputedStyle(e).display !== 'inline') bad.push(`${e.id || e.className || e.tagName}: ${e.textContent}`);
    if (e.tagName === 'BUTTON' || e.tagName === 'LABEL') { const r = e.getBoundingClientRect(); if (r.height < 43.5 || r.width < 43.5) bad.push(`${e.id || e.textContent} is ${r.width.toFixed(0)}x${r.height.toFixed(0)}`); if (r.right > innerWidth + 1) bad.push(`${e.id} leaves the screen`); }
  }
  if (document.documentElement.scrollWidth > innerWidth || scrollY) bad.push('page scrolls');
  return bad;
});
const browser = await chromium.launch();
const file = await sampleOsz('shots 긴 이름의 지어낸 곡 모음 (Hard Easy).osz');
await Promise.all([[384, 722, 3.75], [320, 568, 2]].map(([width, height, dpr]) => test(`screens at ${width}x${height}`, async () => {
  const { page, T, errors, context } = await open(browser, { width, height, dpr, host: 'saves' }), problems = [];
  const shot = async name => { await sleep(250); await page.screenshot({ path: `${SHOTS}/${width}-${name}.png` }); for (const p of await cut(page)) problems.push(`${name}: ${p}`); };
  await shot('1-home');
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
  await T.tapEl('#offset'); await shot('10-play-offset'); await T.tapEl('#stopHere');
  await page.locator('#workBack').tap(); await page.locator('#charts .item').nth(3).tap(); await sleep(300); g = await T.geo(); await T.tap(g.x(3), g.G.top + 100); await sleep(60); await shot('11-view-only');
  await page.locator('#work [data-report]').tap(); await shot('12-report'); await page.locator('#reportClose').tap();
  await page.locator('#workBack').tap(); await page.locator('#listBack').tap(); await sleep(300); await shot('13-home-kept');
  await page.locator('#demo').tap(); await page.waitForSelector('#work.on'); await page.waitForFunction(() => window.__app.work.state().sound !== 'loading'); await T.goTo(20000); await shot('14-demo');
  await T.goTo(26000); await T.tapEl('#play'); await page.waitForSelector('#work.play'); await sleep(2500); await shot('15-demo-play');
  assert.deepStrictEqual(problems, []); assert.deepStrictEqual(errors, []);
  await context.close();
})));
await browser.close(); await closeCore(); finish();
