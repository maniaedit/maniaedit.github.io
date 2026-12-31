// Playwright + CDP multi-touch, as in the tests of trial 3.
import { createRequire } from 'node:module';
import assert from 'node:assert';
import path from 'node:path';
import { mkdirSync, readFileSync, statSync } from 'node:fs';
import { ROOT } from './fixtures.mjs';

const { chromium } = createRequire('/opt/node-tools/')('playwright');
export { assert, chromium };
export const PAGE = 'file://' + path.join(ROOT, 'dist', 'index.html');
export const SHOTS = path.join(ROOT, 'e2e', 'shots');
mkdirSync(SHOTS, { recursive: true });
export const sleep = ms => new Promise(r => setTimeout(r, ms));

/** Stand-ins for the host. Saved files end up in window.__saved as { filename, bytes }. */
const keep = `const S = window.__saved = []; const put = async ({ filename, data }) => { S.push({ filename, bytes: new Uint8Array(await data.arrayBuffer()) }); };`;
export const HOST = {
  none: '',
  saves: `${keep} window.claude = { use: async n => (n === 'downloads' ? { save: async r => { await new Promise(x => setTimeout(x, 80)); await put(r); return { status: 'saved' }; } } : null) };`,
  allowlist: `${keep} window.claude = { use: async () => ({ save: async r => { if (!/\\.zip$/.test(r.filename)) throw { code: 'rejected_extension', message: 'no' }; await put(r); return { status: 'saved' }; } }) };`,
  slow: `${keep} window.claude = { use: async () => ({ save: async r => { await new Promise(x => setTimeout(x, 1200)); await put(r); return { status: 'saved' }; } }) };`,
  declines: `window.claude = { use: async () => ({ save: async () => { throw { code: 'declined', message: 'no' }; } }) };`,
  fails: `window.claude = { use: async () => ({ save: async () => { throw { code: 'unavailable', message: 'no' }; } }) };`,
  isnull: `window.claude = { use: async () => null };`,
  late: `${keep} window.claude = { use: () => new Promise(r => setTimeout(() => r({ save: async q => { await put(q); return { status: 'saved' }; } }), 2500)) };`,
};

export async function open(browser, o = {}) {
  const context = o.context ?? await browser.newContext({ viewport: { width: o.width ?? 384, height: o.height ?? 722 }, deviceScaleFactor: o.dpr ?? 3.75, hasTouch: true, isMobile: true });
  if (o.host && !o.context) await context.addInitScript({ content: HOST[o.host] });
  const page = await context.newPage(), errors = [], requests = [];
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
  page.on('pageerror', e => errors.push(String(e)));
  page.on('request', r => { if (/^https?:/.test(r.url())) requests.push(r.url()); });
  await page.goto(o.url ?? PAGE);
  const cdp = await context.newCDPSession(page);
  return { context, page, cdp, errors, requests, T: new Touch(page, cdp) };
}

const r2 = v => Math.round(v * 100) / 100;
export class Touch {
  constructor(page, cdp) { this.page = page; this.cdp = cdp; this.pts = new Map(); }
  send(type, list) { return this.cdp.send('Input.dispatchTouchEvent', { type, touchPoints: list.map(([id, p]) => ({ x: r2(p.x), y: r2(p.y), id })) }); }
  async down(id, x, y) { this.pts.set(id, { x, y }); await this.send('touchStart', [...this.pts]); }
  async move(id, x, y) { this.pts.set(id, { x, y }); await this.send('touchMove', [...this.pts]); }
  async moveAll(list) { for (const [id, x, y] of list) this.pts.set(id, { x, y }); await this.send('touchMove', [...this.pts]); }
  async up(id) { const p = this.pts.get(id); this.pts.delete(id); await this.send('touchEnd', [[id, p]]); }
  async tap(x, y, hold = 30, id = 9) { await this.down(id, x, y); await sleep(hold); await this.up(id); }
  async glide(id, x0, y0, x1, y1, steps = 8) { for (let i = 1; i <= steps; i++) { await this.move(id, x0 + (x1 - x0) * i / steps, y0 + (y1 - y0) * i / steps); await sleep(12); } }
  async drag(x0, y0, x1, y1, steps = 8, id = 9) { await this.down(id, x0, y0); await this.glide(id, x0, y0, x1, y1, steps); await sleep(130); await this.up(id); }
  /** Two fingers from one pair of places to another, together. */
  async pinch(a0, b0, a1, b1, steps = 12, lift = true) {
    await this.down(1, ...a0); await this.down(2, ...b0);
    for (let i = 1; i <= steps; i++) { const m = (p, q) => [p[0] + (q[0] - p[0]) * i / steps, p[1] + (q[1] - p[1]) * i / steps]; await this.moveAll([[1, ...m(a0, a1)], [2, ...m(b0, b1)]]); await sleep(12); }
    if (lift) { await this.up(1); await this.up(2); }
  }
  async tapEl(sel) { const b = await this.page.locator(sel).boundingBox(); await this.tap(b.x + b.width / 2, b.y + b.height / 2); await sleep(40); }

  state() { return this.page.evaluate(() => window.__app.work.state()); }
  notes() { return this.page.evaluate(() => window.__app.work.cur.open.chart.notes.sorted.map(n => `${n.col}:${n.time}${n.end === null ? '' : '-' + n.end}`)); }
  async settle() { for (let i = 0; i < 200; i++) { const s = await this.state(); if (s.settled && !s.fingers.length) return s; await sleep(20); } throw new Error('did not settle'); }
  async geo() { const s = await this.state(), { G } = s; return { s, G, x: l => G.left + (l + 0.5) * G.laneW, y: t => G.top + G.lineY - (t - s.time) * s.ppb / s.beat, timeAt: y => s.time + (G.top + G.lineY - y) * s.beat / s.ppb }; }
  /** After PLAY: the buttons of the play view answer after a moment only. */
  async playing() { await this.page.waitForSelector('#work.play'); await sleep(420); }
  /** The very moment EDIT comes back. */
  ended() { return this.page.evaluate(() => new Promise(r => { const w = document.getElementById('work'), look = () => { if (w.classList.contains('play')) return false; r(); return true; }; if (!look()) { const o = new MutationObserver(() => { if (look()) o.disconnect(); }); o.observe(w, { attributes: true }); } })); }
  /** Moves the chart so that a time lies on the line. */
  async goTo(time) { await this.page.evaluate(t => { const w = window.__app.work; w.cur.open.view.jump(t); w.invalidate(); }, time); await sleep(60); return this.geo(); }
  /** 5 px below a time's line: where a thumb that aims at it lands. */
  async tapAt(lane, time, hold) { const g = await this.geo(); await this.tap(g.x(lane), g.y(time) + 5, hold); await sleep(30); }
}
export async function openFile(page, file) {
  // (a browser started without a UTF-8 locale cannot open a Korean path, so small files are handed over as bytes)
  await page.setInputFiles('#file', statSync(file).size > 4e7 ? file : { name: path.basename(file), mimeType: 'application/octet-stream', buffer: readFileSync(file) });
  await page.waitForSelector('#list.on', { timeout: 60000 });
}
export async function openChart(page, nth = 0) { await page.locator('#charts .item').nth(nth).tap(); await page.waitForSelector('#work.on'); await page.waitForFunction(() => window.__app.work.state().sound !== 'loading', null, { timeout: 60000 }); }

/** Opens the settings of the nth difficulty; replaces a text as a person does: tap, select all, type. */
export async function openSetup(page, nth = 0) { await page.locator('#charts .item').nth(nth).locator('.gear').tap(); await page.waitForSelector('#setup.on'); await sleep(420); }
export async function back(page, screen) { await page.locator(`#${screen}Back`).tap(); await page.waitForSelector('#list.on'); await sleep(420); }
export async function type(page, label, text) { const input = page.locator('.screen.on').getByLabel(label, { exact: true }); await input.tap(); await page.keyboard.press('ControlOrMeta+a'); await page.keyboard.press('Delete'); await page.keyboard.type(text); return input; }
/** A keyboard of so many px: Chrome on Android makes the visual viewport lower, and leaves the page as it is. */
export async function keyboard(page, px) {
  await page.evaluate(px => { const v = window.visualViewport; Object.defineProperty(v, 'height', { configurable: true, get: () => innerHeight - px }); v.dispatchEvent(new Event('resize')); }, px); await sleep(60);
  assert.deepStrictEqual(await page.evaluate(() => [document.getElementById('app'), document.body, document.documentElement].map(e => e.scrollTop)), [0, 0, 0], 'only the fields scroll');
}

let failed = 0;
export async function test(name, fn) {
  if (process.argv[2] && !name.includes(process.argv[2])) return;
  ran++;
  const t0 = Date.now();
  try { await fn(); console.log(`  ok   ${name} (${((Date.now() - t0) / 1000).toFixed(1)} s)`); }
  catch (e) { failed++; console.log(`  FAIL ${name}\n       ${String(e.stack ?? e).split('\n').slice(0, 7).join('\n       ')}`); }
}
let ran = 0;
export const finish = () => { console.log(failed ? `${failed} failed` : ran ? 'all ok' : 'nothing ran'); process.exitCode = failed || !ran ? 1 : 0; };
/** Runs jobs a few at a time. */
export async function pool(jobs, n = 3) { const q = [...jobs]; await Promise.all(Array.from({ length: n }, async () => { while (q.length) await q.shift()(); })); }
