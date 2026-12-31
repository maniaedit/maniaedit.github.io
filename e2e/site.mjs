// The finished page in the root of the repository, over http as GitHub Pages serves it. Another address: SITE=https://… node e2e/site.mjs
import { createReadStream, existsSync, statSync } from 'node:fs';
import { createServer } from 'node:http';
import path from 'node:path';
import { closeCore, core, ROOT, sampleOsz } from './fixtures.mjs';
import { readFileSync } from 'node:fs';
import { assert, chromium, finish, open, openChart, openFile, sleep, test } from './lib.mjs';

const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.md': 'text/markdown' };
const server = createServer((q, a) => {
  const file = path.join(ROOT, path.normalize(decodeURIComponent(new URL(q.url, 'http://x').pathname)).replace(/\/$/, '/index.html'));
  if (!existsSync(file) || !statSync(file).isFile()) return void a.writeHead(404).end();
  a.writeHead(200, { 'content-type': TYPES[path.extname(file)] ?? 'application/octet-stream' });
  createReadStream(file).pipe(a);
});
await new Promise(r => server.listen(0, '127.0.0.1', r));
const url = process.env.SITE ?? `http://127.0.0.1:${server.address().port}/`;

const proxy = process.env.SITE && process.env.HTTPS_PROXY;
const browser = await chromium.launch(proxy ? { proxy: { server: proxy } } : {});
const { zip } = await core();
const set = await sampleOsz();
for (const [width, height] of [[384, 722], [320, 568]])
  await test(`the public page: open, edit, set OD, export a real .osz, come back to it, ${width} px`, async () => {
    const c = await open(browser, { url, width, height });
    const { page, context, T } = c;
    await openFile(page, set.path); await openChart(page, 0); await T.tapAt(2, 1200);
    await page.evaluate(() => { const { song, keeper } = window.__app; song.settings(0).set('od', 9.1); keeper.edited(); });
    await page.locator('#workExport').tap(); await page.waitForFunction(() => !document.querySelector('#sheetSave').disabled);
    const [d] = await Promise.all([page.waitForEvent('download'), page.locator('#sheetSave').tap()]);
    assert.strictEqual(d.suggestedFilename(), 'made-up set-edit.osz');
    const files = zip.openOsz(new Uint8Array(readFileSync(await d.path()))), { doc } = files.difficulties[0];
    assert.strictEqual(doc.info.od, 9.1); assert(doc.chart.notes.some(n => n.col === 2 && n.time === 1200));
    await sleep(1000); await page.close();
    const e = await open(browser, { url, context }); await e.page.locator('#kept .item').first().tap(); await e.page.waitForSelector('#work.on');
    assert((await e.T.notes()).includes('2:1200'));
    assert.deepStrictEqual([c.errors, e.errors], [[], []]);
    assert.deepStrictEqual([...c.requests, ...e.requests], [url, url], 'the page asks for nothing but itself');
    await context.close();
  });
await browser.close(); await closeCore(); server.close(); finish();
