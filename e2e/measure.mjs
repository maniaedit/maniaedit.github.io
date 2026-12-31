// Measured numbers: a 42 MB set with 6,000 notes and 600 SV changes, 384x722 at DPR 3.75 (1440 px wide). Run it alone.
import { bigOsz, closeCore, sampleOsz } from './fixtures.mjs';
import { chromium, open, openChart, openFile, sleep } from './lib.mjs';
const browser = await chromium.launch(), big = await bigOsz(), small = await sampleOsz('m.osz');
const q = (a, p) => a.length ? [...a].sort((x, y) => x - y)[Math.min(a.length - 1, Math.floor(a.length * p))] : NaN;
const f = v => v.toFixed(2);
for (const [name, slow] of [['no throttling', 1], ['CPU 4x slower', 4]]) {
  const { page, T, cdp, errors, context } = await open(browser); await cdp.send('Emulation.setCPUThrottlingRate', { rate: slow });
  let t = Date.now(); await openFile(page, big.path); const list = Date.now() - t; t = Date.now(); await openChart(page); const chart = Date.now() - t;
  const cost = await page.evaluate(async () => {
    const w = window.__app.work, view = w.cur.open.view, out = {}; w.moving = true;
    for (const [k, ppb] of [['edit', 176], ['editOut', 44]]) { view.ppb = ppb; const c = window.__log.edit; c.cost.length = 0; c.gap.length = 0; c.n = 0;
      for (let i = 0; i < 90; i++) { view.jump(20000 + i * 1500); w.moving = true; w.invalidate(); await new Promise(requestAnimationFrame); }
      out[k] = [...c.cost]; out[k + 'Gap'] = [...c.gap]; }
    view.ppb = 176; return out; });
  const plays = {};
  for (const mode of ['SV off', 'SV on']) {
    await T.goTo(60000); await page.evaluate(() => { window.__log.play.cost.length = 0; window.__log.play.gap.length = 0; window.__log.play.n = 0; }); await sleep(420);
    await T.tapEl('#play'); await page.waitForSelector('#work.play'); await sleep(420); if (mode === 'SV on') await T.tapEl('#sv'); await page.evaluate(() => { window.__log.play.cost.length = 0; window.__log.play.gap.length = 0; window.__log.play.n = 0; });
    await sleep(6000); plays[mode] = await page.evaluate(() => ({ cost: [...window.__log.play.cost], gap: [...window.__log.play.gap] })); await T.tapEl('#stopHere');
  }
  await page.evaluate(() => { window.__log.save.buildMs = 0; window.__log.save.ms = 0; }); await T.goTo(60000); await T.tapAt(1, 60300); await sleep(1500); const save = await page.evaluate(() => window.__log.save);
  t = Date.now(); await page.locator('#workExport').tap(); await sleep(50); const ex = await page.evaluate(() => { const t0 = performance.now(), b = window.__app.song.export(); return [performance.now() - t0, b.length]; });
  console.log(`${name}: list ${list} ms, chart+sound ${chart} ms, export ${f(ex[0])} ms for ${(ex[1] / 1048576).toFixed(0)} MB, autosave text ${save.buildMs} ms, write ${save.ms} ms`);
  for (const [mode, play] of Object.entries(plays)) console.log(`  play, ${mode}: ${play.cost.length} frames: script cost median ${f(q(play.cost, .5))} p95 ${f(q(play.cost, .95))} max ${f(q(play.cost, 1))} ms; gap median ${f(q(play.gap, .5))} p95 ${f(q(play.gap, .95))} max ${f(q(play.gap, 1))} ms`);
  console.log(`  edit draw 176 px/beat median ${f(q(cost.edit, .5))} p95 ${f(q(cost.edit, .95))}; 44 px/beat median ${f(q(cost.editOut, .5))} p95 ${f(q(cost.editOut, .95))} ms; gaps median ${f(q(cost.editGap, .5))} / ${f(q(cost.editOutGap, .5))} ms`, errors);
  console.log('  ' + (await page.evaluate(() => window.__log.decode && JSON.stringify(window.__log.decode))));
  await context.close();
}
void small; await browser.close(); await closeCore();
